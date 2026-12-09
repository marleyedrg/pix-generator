// Página "Registrar entrega": formulário -> gravação -> vídeo + texto para o WhatsApp.
(function () {
  const RASCUNHO_KEY = "entrega-rascunho-v1";
  const CAMPOS = ["produto", "quantidade", "cliente", "recebedor", "endereco"];
  const OBRIGATORIOS = {
    produto: "Informe o produto",
    quantidade: "Informe a quantidade",
    cliente: "Informe o cliente",
    recebedor: "Informe quem está recebendo",
  };

  const $ = (id) => document.getElementById(id);

  const form = $("entrega-form");
  const campos = $("campos");
  const aviso = $("aviso");
  const btnIniciar = $("btn-iniciar");
  const btnFinalizar = $("btn-finalizar");
  const btnCancelar = $("btn-cancelar");
  const acoesInicio = $("acoes-inicio");
  const acoesGravando = $("acoes-gravando");
  const status = $("status");
  const statusTexto = $("status-texto");
  const statusTempo = $("status-tempo");
  const statusTamanho = $("status-tamanho");
  const gpsStatus = $("gps-status");
  const gpsLink = $("gps-link");
  const secaoForm = $("secao-form");
  const secaoResultado = $("secao-resultado");
  const avisoResultado = $("aviso-resultado");
  const videoFinal = $("video-final");
  const textoFinal = $("texto-final");
  const feedback = $("feedback");
  const cardRecuperar = $("recuperar");
  const recuperarTexto = $("recuperar-texto");

  let gravador = null;
  let sessao = null;
  let finalizando = false;
  let melhorPosicao = null;
  let watchId = null;
  let tempoGravadoMs = 0;
  let inicioTrecho = null;
  let pausas = 0;
  let relogio = null;
  let wakeLock = null;
  let resultado = null;
  let pendente = null;

  /* ---------- formatação ---------- */

  const doisDigitos = (n) => String(n).padStart(2, "0");

  function formatarTempo(ms) {
    const total = Math.floor(ms / 1000);
    const minutos = Math.floor(total / 60);
    return `${doisDigitos(minutos)}:${doisDigitos(total % 60)}`;
  }

  function formatarTamanho(bytes) {
    return bytes < 1024 * 1024
      ? `${Math.round(bytes / 1024)} KB`
      : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function formatarDataHora(data) {
    return `${doisDigitos(data.getDate())}/${doisDigitos(data.getMonth() + 1)}/${data.getFullYear()} ${doisDigitos(data.getHours())}:${doisDigitos(data.getMinutes())}`;
  }

  function coordenadas(posicao) {
    return `${posicao.lat.toFixed(6)}, ${posicao.lng.toFixed(6)}`;
  }

  function linkMaps(posicao) {
    return `https://maps.google.com/?q=${posicao.lat.toFixed(6)},${posicao.lng.toFixed(6)}`;
  }

  function slug(texto) {
    return (texto || "cliente")
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 30) || "cliente";
  }

  function nomeArquivo(s) {
    const d = new Date(s.finalizadoEm || s.iniciadoEm);
    const data = `${d.getFullYear()}${doisDigitos(d.getMonth() + 1)}${doisDigitos(d.getDate())}`;
    const hora = `${doisDigitos(d.getHours())}${doisDigitos(d.getMinutes())}`;
    return `entrega-${data}-${hora}-${slug(s.dados.cliente)}.mp4`;
  }

  function montarTexto(s) {
    const d = s.dados;
    const linhas = [
      "*ENTREGA REGISTRADA*",
      "",
      `*Produto:* ${d.produto}`,
      `*Quantidade:* ${d.quantidade}`,
      `*Cliente:* ${d.cliente}`,
      `*Recebido por:* ${d.recebedor}`,
      `*Data/hora:* ${formatarDataHora(new Date(s.finalizadoEm || s.iniciadoEm))}`,
    ];

    if (s.posicao) {
      linhas.push(`*Localização:* ${linkMaps(s.posicao)}`);
      linhas.push(`*Coordenadas:* ${coordenadas(s.posicao)} (precisão ±${s.posicao.precisao} m)`);
    } else {
      linhas.push("*Localização:* GPS indisponível");
    }

    if (d.endereco) {
      linhas.push(`*Endereço:* ${d.endereco}`);
    }

    const pausasTexto = s.pausas ? ` (pausado ${s.pausas}x)` : "";
    linhas.push(`*Vídeo:* ${formatarTempo(s.duracaoMs || 0)}${pausasTexto}`);

    return linhas.join("\n");
  }

  /* ---------- mensagens ---------- */

  function mostrarAviso(elemento, texto, erro = false) {
    elemento.textContent = texto;
    elemento.classList.toggle("aviso--erro", erro);
    elemento.hidden = !texto;
  }

  function mostrarFeedback(texto, erro = false) {
    feedback.textContent = texto;
    feedback.classList.toggle("aviso--erro", erro);
    feedback.hidden = false;
    clearTimeout(feedback._timer);
    feedback._timer = setTimeout(() => {
      feedback.hidden = true;
    }, 6000);
  }

  function mensagemErroCamera(erro) {
    switch (erro && erro.name) {
      case "SemMp4Error":
        return "Este celular não grava .mp4 pelo navegador, e o WhatsApp não aceitaria o vídeo. Atualize o Chrome e tente de novo.";
      case "NotAllowedError":
      case "SecurityError":
        return "Permissão de câmera ou microfone negada. Toque no cadeado da barra de endereço, libere câmera e microfone e tente de novo.";
      case "NotReadableError":
        return "A câmera está sendo usada por outro app. Feche esse app e tente de novo.";
      case "NotFoundError":
      case "OverconstrainedError":
        return "Não encontrei câmera ou microfone neste aparelho.";
      default:
        return `Não consegui abrir a câmera (${(erro && erro.message) || "erro desconhecido"}).`;
    }
  }

  // Botões destrutivos pedem um segundo toque em até 3 segundos.
  function confirmarComDoisToques(botao, textoConfirmar, acao) {
    const original = botao.textContent;
    let timer = null;

    botao.addEventListener("click", () => {
      if (botao.dataset.confirmando) {
        delete botao.dataset.confirmando;
        clearTimeout(timer);
        botao.textContent = original;
        acao();
        return;
      }

      botao.dataset.confirmando = "1";
      botao.textContent = textoConfirmar;
      timer = setTimeout(() => {
        delete botao.dataset.confirmando;
        botao.textContent = original;
      }, 3000);
    });
  }

  /* ---------- formulário e rascunho ---------- */

  function lerDados() {
    const dados = {};
    CAMPOS.forEach((campo) => {
      dados[campo] = form.elements[campo].value.trim();
    });
    return dados;
  }

  function salvarRascunho() {
    try {
      localStorage.setItem(RASCUNHO_KEY, JSON.stringify(lerDados()));
    } catch {
      /* armazenamento cheio ou bloqueado: segue sem rascunho */
    }
  }

  function carregarRascunho() {
    try {
      const dados = JSON.parse(localStorage.getItem(RASCUNHO_KEY) || "{}");
      CAMPOS.forEach((campo) => {
        if (dados[campo]) {
          form.elements[campo].value = dados[campo];
        }
      });
    } catch {
      /* rascunho inválido: ignora */
    }
  }

  function limparErros() {
    form.querySelectorAll(".field__error").forEach((el) => el.remove());
    form.querySelectorAll(".invalid").forEach((el) => el.classList.remove("invalid"));
  }

  function validar() {
    limparErros();
    let primeiroInvalido = null;

    Object.entries(OBRIGATORIOS).forEach(([campo, mensagem]) => {
      const input = form.elements[campo];

      if (!input.value.trim()) {
        input.classList.add("invalid");
        const erro = document.createElement("span");
        erro.className = "field__error";
        erro.textContent = mensagem;
        input.parentElement.appendChild(erro);
        primeiroInvalido = primeiroInvalido || input;
      }
    });

    if (primeiroInvalido) {
      primeiroInvalido.focus();
      return false;
    }

    return true;
  }

  form.addEventListener("input", salvarRascunho);

  /* ---------- GPS ---------- */

  const PRECISAO_BOA = 20;
  const PRECISAO_ACEITAVEL = 50;
  const LEITURA_VELHA_MS = 3 * 60 * 1000;

  function qualidadeGps(precisao) {
    if (precisao <= PRECISAO_BOA) return "boa";
    if (precisao <= PRECISAO_ACEITAVEL) return "media";
    return "fraca";
  }

  function mostrarGps() {
    const caixa = $("gps");
    const dica = $("gps-dica");

    if (!melhorPosicao) {
      gpsLink.hidden = true;
      dica.hidden = true;
      caixa.dataset.qualidade = "buscando";
      return;
    }

    const qualidade = qualidadeGps(melhorPosicao.precisao);
    const rotulos = { boa: "boa", media: "razoável", fraca: "fraca" };

    caixa.dataset.qualidade = qualidade;
    gpsStatus.textContent = `${coordenadas(melhorPosicao)} · ±${melhorPosicao.precisao} m (precisão ${rotulos[qualidade]})`;
    gpsStatus.classList.remove("aviso--erro");
    gpsLink.href = linkMaps(melhorPosicao);
    gpsLink.textContent = "Ver no Google Maps";
    gpsLink.hidden = false;

    if (qualidade === "boa") {
      dica.hidden = true;
    } else {
      dica.textContent =
        qualidade === "fraca"
          ? "Ainda impreciso: o celular deve estar usando Wi-Fi ou antena, não o GPS. Fique num lugar aberto por alguns segundos e confira se a \"Precisão da localização do Google\" está ligada nas configurações de localização do Android."
          : "Melhorando… espere alguns segundos em lugar aberto.";
      dica.hidden = false;
    }
  }

  function aoReceberPosicao(posicao) {
    const nova = {
      lat: posicao.coords.latitude,
      lng: posicao.coords.longitude,
      precisao: Math.round(posicao.coords.accuracy),
      em: posicao.timestamp,
    };

    // Guarda sempre a leitura mais precisa. Uma leitura pior só substitui
    // se a guardada for de mais de 3 minutos atrás (você pode ter se mudado)
    // e a nova ainda for aceitável.
    const guardadaVelha =
      melhorPosicao &&
      nova.em - melhorPosicao.em > LEITURA_VELHA_MS &&
      nova.precisao <= PRECISAO_ACEITAVEL;

    if (!melhorPosicao || nova.precisao <= melhorPosicao.precisao || guardadaVelha) {
      melhorPosicao = nova;
      mostrarGps();

      if (sessao && gravador) {
        sessao.posicao = melhorPosicao;
        persistirSessao();
      }
    }
  }

  function aoErroGps(erro) {
    if (melhorPosicao) {
      return;
    }

    const mensagens = {
      1: "Permissão de localização negada. Libere no cadeado da barra de endereço ou preencha o endereço abaixo.",
      3: "O GPS está demorando. Toque em Atualizar ou preencha o endereço abaixo.",
    };

    gpsStatus.textContent =
      mensagens[erro.code] || "Não consegui obter a localização. Toque em Atualizar ou preencha o endereço abaixo.";
    gpsStatus.classList.add("aviso--erro");
  }

  function iniciarGps() {
    if (!("geolocation" in navigator)) {
      gpsStatus.textContent = "Este navegador não tem GPS. Preencha o endereço abaixo.";
      gpsStatus.classList.add("aviso--erro");
      return;
    }

    pararGps();
    melhorPosicao = null;
    mostrarGps();
    gpsStatus.textContent = "Buscando localização…";
    gpsStatus.classList.remove("aviso--erro");

    watchId = navigator.geolocation.watchPosition(aoReceberPosicao, aoErroGps, {
      enableHighAccuracy: true,
      maximumAge: 0,
      timeout: 60000,
    });
  }

  function pararGps() {
    if (watchId !== null) {
      navigator.geolocation.clearWatch(watchId);
      watchId = null;
    }
  }

  $("btn-gps").addEventListener("click", iniciarGps);

  /* ---------- tela ligada ---------- */

  async function pedirWakeLock() {
    try {
      if ("wakeLock" in navigator && !document.hidden) {
        wakeLock = await navigator.wakeLock.request("screen");
      }
    } catch {
      /* sem wake lock: a tela pode apagar e pausar a gravação */
    }
  }

  function liberarWakeLock() {
    if (wakeLock) {
      wakeLock.release().catch(() => {});
      wakeLock = null;
    }
  }

  /* ---------- gravação ---------- */

  function tempoAtual() {
    return tempoGravadoMs + (inicioTrecho ? Date.now() - inicioTrecho : 0);
  }

  function atualizarStatus() {
    statusTempo.textContent = formatarTempo(tempoAtual());
    // O Chrome só entrega o .mp4 ao parar, então o tamanho fica 0 até lá: nesse caso não mostra.
    statusTamanho.textContent = gravador && gravador.bytes > 0 ? formatarTamanho(gravador.bytes) : "";
  }

  function definirEstadoStatus(estado, texto) {
    status.dataset.estado = estado;
    statusTexto.textContent = texto;
  }

  function persistirSessao() {
    if (!sessao) {
      return;
    }

    sessao.duracaoMs = tempoAtual();
    sessao.pausas = pausas;
    sessao.atualizadoEm = Date.now();
    EntregaArmazenamento.salvarSessao(sessao).catch(() => {});
  }

  function telaGravando(gravando) {
    campos.disabled = gravando;
    acoesInicio.hidden = gravando;
    acoesGravando.hidden = !gravando;
    status.hidden = !gravando;
    cardRecuperar.hidden = gravando || !pendente;
  }

  form.addEventListener("submit", async (evento) => {
    evento.preventDefault();

    if (gravador || !validar()) {
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      mostrarAviso(aviso, "Este navegador não permite gravar vídeo. Abra pelo Chrome, num endereço https.", true);
      return;
    }

    if (!Gravador.escolherMime()) {
      mostrarAviso(aviso, mensagemErroCamera({ name: "SemMp4Error" }), true);
      return;
    }

    btnIniciar.disabled = true;
    mostrarAviso(aviso, "Abrindo a câmera… se o celular pedir, permita câmera e microfone.");

    sessao = {
      id: `e${Date.now()}`,
      dados: lerDados(),
      iniciadoEm: Date.now(),
      posicao: melhorPosicao,
      pausas: 0,
      duracaoMs: 0,
    };

    gravador = new Gravador({
      sessao: sessao.id,
      aoEncerrarCamera: () => {
        if (!document.hidden) {
          finalizar("A câmera foi desligada pelo celular (ligação ou outro app). O vídeo foi salvo até aqui.");
        }
      },
      aoErro: (erro) => {
        console.error("Erro na gravação:", erro);
        finalizar("Aconteceu um erro na gravação. O vídeo foi salvo até aqui.");
      },
    });

    try {
      await EntregaArmazenamento.salvarSessao(sessao);
      await gravador.iniciar();
    } catch (erro) {
      gravador.liberar();
      gravador = null;
      await EntregaArmazenamento.apagarSessao(sessao.id).catch(() => {});
      sessao = null;
      btnIniciar.disabled = false;
      mostrarAviso(aviso, mensagemErroCamera(erro), true);
      return;
    }

    btnIniciar.disabled = false;
    mostrarAviso(aviso, "");
    tempoGravadoMs = 0;
    pausas = 0;
    inicioTrecho = Date.now();
    definirEstadoStatus("gravando", "Gravando");
    telaGravando(true);
    atualizarStatus();
    relogio = setInterval(atualizarStatus, 500);
    pedirWakeLock();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  document.addEventListener("visibilitychange", () => {
    if (!gravador || finalizando) {
      return;
    }

    if (document.hidden) {
      if (gravador.estado === "gravando") {
        gravador.pausar();
        tempoGravadoMs += Date.now() - inicioTrecho;
        inicioTrecho = null;
        pausas += 1;
        definirEstadoStatus("pausado", "Pausado");
        persistirSessao();
      }
      return;
    }

    if (gravador.estado === "pausado") {
      if (gravador.retomar()) {
        inicioTrecho = Date.now();
        definirEstadoStatus("gravando", "Gravando");
        pedirWakeLock();
        persistirSessao();
      } else {
        finalizar("O celular desligou a câmera enquanto você estava fora da página. O vídeo foi salvo até a pausa.");
      }
    }
  });

  window.addEventListener("beforeunload", (evento) => {
    if (gravador) {
      evento.preventDefault();
      evento.returnValue = "";
    }
  });

  async function finalizar(motivo) {
    if (!gravador || finalizando) {
      return;
    }

    finalizando = true;

    if (inicioTrecho) {
      tempoGravadoMs += Date.now() - inicioTrecho;
      inicioTrecho = null;
    }

    clearInterval(relogio);
    liberarWakeLock();
    definirEstadoStatus("salvando", "Salvando vídeo…");
    acoesGravando.hidden = true;

    let video;

    try {
      video = await gravador.parar();
    } catch (erro) {
      console.error("Falha ao montar o vídeo:", erro);
      gravador = null;
      finalizando = false;
      telaGravando(false);
      mostrarAviso(aviso, "Não consegui montar o vídeo. Recarregue a página e use \"Recuperar\".", true);
      return;
    }

    gravador = null;
    sessao.duracaoMs = tempoGravadoMs;
    sessao.pausas = pausas;
    sessao.posicao = melhorPosicao || sessao.posicao;
    sessao.finalizadoEm = Date.now();
    await EntregaArmazenamento.salvarSessao(sessao).catch(() => {});

    finalizando = false;
    telaGravando(false);
    mostrarResultado(sessao, video, motivo);
  }

  async function cancelar() {
    if (!gravador || finalizando) {
      return;
    }

    finalizando = true;
    clearInterval(relogio);
    liberarWakeLock();

    const id = sessao.id;
    await gravador.parar().catch(() => {});
    await EntregaArmazenamento.apagarSessao(id).catch(() => {});

    gravador = null;
    sessao = null;
    inicioTrecho = null;
    finalizando = false;
    telaGravando(false);
    mostrarAviso(aviso, "Gravação descartada.");
  }

  confirmarComDoisToques(btnFinalizar, "Toque de novo para finalizar", () => finalizar());
  confirmarComDoisToques(btnCancelar, "Toque de novo para descartar", cancelar);

  /* ---------- resultado ---------- */

  function mostrarResultado(s, video, motivo) {
    pararGps();

    if (resultado && resultado.url) {
      URL.revokeObjectURL(resultado.url);
    }

    resultado = {
      sessaoId: s.id,
      blob: video,
      nome: nomeArquivo(s),
      texto: montarTexto(s),
      url: URL.createObjectURL(video),
    };

    videoFinal.src = resultado.url;
    textoFinal.value = resultado.texto;

    if (video.size === 0) {
      mostrarAviso(
        avisoResultado,
        "Não há vídeo salvo desta entrega: o Chrome só entrega o .mp4 quando a gravação é finalizada, e ela foi interrompida antes. O texto está pronto para enviar.",
        true
      );
    } else {
      mostrarAviso(avisoResultado, motivo || "", Boolean(motivo));
    }

    secaoForm.hidden = true;
    cardRecuperar.hidden = true;
    secaoResultado.hidden = false;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function copiarTexto(texto) {
    try {
      await navigator.clipboard.writeText(texto);
      return true;
    } catch {
      textoFinal.select();
      try {
        return document.execCommand("copy");
      } catch {
        return false;
      }
    }
  }

  function baixarVideo() {
    const link = document.createElement("a");
    link.href = resultado.url;
    link.download = resultado.nome;
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  $("btn-compartilhar").addEventListener("click", async () => {
    if (!resultado) {
      return;
    }

    // O WhatsApp costuma descartar o texto quando vai junto com um arquivo,
    // então o texto vai para a área de transferência antes.
    const copiado = copiarTexto(resultado.texto);
    const arquivo = new File([resultado.blob], resultado.nome, { type: "video/mp4" });

    if (navigator.canShare && navigator.canShare({ files: [arquivo] })) {
      try {
        await navigator.share({ files: [arquivo], text: resultado.texto });
        await copiado;
        mostrarFeedback("Texto copiado. Se a mensagem não aparecer no WhatsApp, é só colar na conversa.");
      } catch (erro) {
        if (erro.name !== "AbortError") {
          mostrarFeedback("Não consegui compartilhar. Use \"Baixar vídeo\" e \"Copiar texto\".", true);
        }
      }
      return;
    }

    baixarVideo();
    await copiado;
    mostrarFeedback("Este navegador não envia arquivos direto. Baixei o vídeo e copiei o texto.");
  });

  $("btn-baixar").addEventListener("click", () => {
    if (resultado) {
      baixarVideo();
    }
  });

  $("btn-copiar").addEventListener("click", async () => {
    if (resultado && (await copiarTexto(resultado.texto))) {
      mostrarFeedback("Texto copiado!");
    }
  });

  confirmarComDoisToques($("btn-nova"), "Toque de novo: apaga este vídeo do app", async () => {
    if (resultado) {
      await EntregaArmazenamento.apagarSessao(resultado.sessaoId).catch(() => {});
      URL.revokeObjectURL(resultado.url);
      videoFinal.removeAttribute("src");
      resultado = null;
    }

    sessao = null;
    form.reset();
    limparErros();
    localStorage.removeItem(RASCUNHO_KEY);
    mostrarAviso(aviso, "");
    secaoResultado.hidden = true;
    secaoForm.hidden = false;
    iniciarGps();
    verificarPendentes();
  });

  /* ---------- recuperação ---------- */

  async function verificarPendentes() {
    let sessoes = [];

    try {
      sessoes = await EntregaArmazenamento.listarSessoes();
    } catch {
      return;
    }

    sessoes = sessoes.filter((s) => !resultado || s.id !== resultado.sessaoId);
    pendente = sessoes.sort((a, b) => b.iniciadoEm - a.iniciadoEm)[0] || null;

    if (!pendente || gravador) {
      cardRecuperar.hidden = true;
      return;
    }

    const quando = formatarDataHora(new Date(pendente.finalizadoEm || pendente.iniciadoEm));
    const situacao = pendente.finalizadoEm ? "finalizada" : "interrompida";
    recuperarTexto.textContent = `${pendente.dados.cliente} · ${quando} (${situacao})`;
    cardRecuperar.hidden = false;
  }

  $("btn-recuperar").addEventListener("click", async () => {
    if (!pendente || gravador) {
      return;
    }

    const pedacos = await EntregaArmazenamento.lerPedacos(pendente.id).catch(() => []);
    const interrompida = !pendente.finalizadoEm;

    if (interrompida) {
      pendente.finalizadoEm = pendente.atualizadoEm || pendente.iniciadoEm;
      await EntregaArmazenamento.salvarSessao(pendente).catch(() => {});
    }

    sessao = pendente;
    pendente = null;
    mostrarResultado(
      sessao,
      new Blob(pedacos, { type: "video/mp4" }),
      interrompida ? "Gravação recuperada. O final do vídeo pode estar cortado." : ""
    );
  });

  confirmarComDoisToques($("btn-descartar"), "Toque de novo para apagar", async () => {
    if (pendente) {
      await EntregaArmazenamento.apagarSessao(pendente.id).catch(() => {});
    }
    verificarPendentes();
  });

  /* ---------- início ---------- */

  carregarRascunho();
  iniciarGps();
  verificarPendentes();

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("../service-worker.js").catch((erro) => {
        console.warn("Falha ao registrar o Service Worker:", erro);
      });
    });
  }
})();
