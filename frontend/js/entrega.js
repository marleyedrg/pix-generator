// Página "Registrar entrega": orquestra gravação, formulário e recuperação.
(function () {
  const {
    formatarTempo,
    formatarTamanho,
    formatarIsoComFuso,
    formatarDataHoraExata,
    mensagemErroCamera,
  } = window.EntregaFormatacao;

  const RASCUNHO_KEY = "entrega-rascunho-v2";
  const CAMPOS = ["recebedor"];
  const OBRIGATORIOS = {
    recebedor: "Informe quem está recebendo",
  };

  const $ = (id) => document.getElementById(id);

  const form = $("entrega-form");
  const avisoInicio = $("aviso-inicio");
  const aviso = $("aviso");
  const btnIniciar = $("btn-iniciar");
  const btnCancelar = $("btn-cancelar");
  const secaoInicio = $("secao-inicio");
  const secaoForm = $("secao-form");
  const acoesGravando = $("acoes-gravando");
  const status = $("status");
  const statusTexto = $("status-texto");
  const statusTempo = $("status-tempo");
  const statusTamanho = $("status-tamanho");
  const horaInicioInput = $("hora-inicio");
  const incluirHorario = $("incluir-horario");
  const secaoResultado = $("secao-resultado");
  const cardRecuperar = $("recuperar");
  const recuperarTexto = $("recuperar-texto");

  let gravador = null;
  let sessao = null;
  let finalizando = false;
  let tempoGravadoMs = 0;
  let inicioTrecho = null;
  let pausas = 0;
  let relogio = null;
  let wakeLock = null;
  let pendente = null;

  /* ---------- mensagens e confirmação ---------- */

  function mostrarAviso(elemento, texto, erro = false) {
    elemento.textContent = texto;
    elemento.classList.toggle("aviso--erro", erro);
    elemento.hidden = !texto;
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

  /* ---------- módulos ---------- */

  const gps = window.EntregaGps.criarGps({
    incluirEl: $("incluir-gps"),
    caixaEl: $("gps"),
    statusEl: $("gps-status"),
    dicaEl: $("gps-dica"),
    linkEl: $("gps-link"),
    btnAtualizarEl: $("btn-gps"),
    aoMudar: ({ ativo, posicao }) => {
      if (sessao && gravador) {
        sessao.incluirGps = ativo;
        sessao.posicao = posicao;
        persistirSessao();
      }
    },
  });

  const resultadoView = window.EntregaResultado.criarResultado({
    avisoEl: $("aviso-resultado"),
    resumoInicioEl: $("resumo-inicio"),
    resumoFimEl: $("resumo-fim"),
    videoEl: $("video-final"),
    textoEl: $("texto-final"),
    feedbackEl: $("feedback"),
    btnCompartilharEl: $("btn-compartilhar"),
    btnBaixarEl: $("btn-baixar"),
    btnCopiarEl: $("btn-copiar"),
    mostrarAviso,
  });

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

  function limparErros() {
    form.querySelectorAll(".field__error").forEach((el) => el.remove());
    form.querySelectorAll(".invalid").forEach((el) => el.classList.remove("invalid"));
  }

  function adicionarErro(input, mensagem) {
    input.classList.add("invalid");
    const erro = document.createElement("span");
    erro.className = "field__error";
    erro.textContent = mensagem;
    input.parentElement.appendChild(erro);
  }

  function validar() {
    limparErros();
    let primeiroInvalido = null;

    Object.entries(OBRIGATORIOS).forEach(([campo, mensagem]) => {
      const input = form.elements[campo];
      if (!input.value.trim()) {
        adicionarErro(input, mensagem);
        primeiroInvalido = primeiroInvalido || input;
      }
    });

    if (primeiroInvalido) {
      primeiroInvalido.focus();
      return false;
    }

    return true;
  }

  form.addEventListener("input", () => {
    salvarRascunho();
    if (sessao && gravador) {
      sessao.dados = lerDados();
      persistirSessao();
    }
  });

  incluirHorario.addEventListener("change", () => {
    if (sessao && gravador) {
      sessao.incluirHorario = incluirHorario.checked;
      persistirSessao();
    }
  });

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

  function mostrarTelaInicio() {
    secaoInicio.hidden = false;
    secaoForm.hidden = true;
    secaoResultado.hidden = true;
    status.hidden = true;
    cardRecuperar.hidden = !pendente;
  }

  function mostrarTelaGravando() {
    secaoInicio.hidden = true;
    secaoForm.hidden = false;
    secaoResultado.hidden = true;
    acoesGravando.hidden = false;
    status.hidden = false;
    cardRecuperar.hidden = true;
  }

  function mostrarTelaResultado(s, video, motivo) {
    gps.parar();
    resultadoView.mostrar(s, video, motivo);
    secaoInicio.hidden = true;
    secaoForm.hidden = true;
    cardRecuperar.hidden = true;
    secaoResultado.hidden = false;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function iniciarGravacao() {
    if (gravador) {
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      mostrarTelaInicio();
      mostrarAviso(avisoInicio, "Este navegador não permite gravar vídeo. Abra pelo Chrome, num endereço https.", true);
      return;
    }

    if (!Gravador.escolherMime()) {
      mostrarTelaInicio();
      mostrarAviso(avisoInicio, mensagemErroCamera({ name: "SemMp4Error" }), true);
      return;
    }

    btnIniciar.disabled = true;
    secaoInicio.hidden = true;
    secaoForm.hidden = true;
    secaoResultado.hidden = true;
    cardRecuperar.hidden = true;
    definirEstadoStatus("salvando", "Abrindo câmera…");
    statusTempo.textContent = "";
    statusTamanho.textContent = "";
    status.hidden = false;

    const agora = new Date();
    const iniciadoEm = agora.getTime();
    const iniciadoEmISO = formatarIsoComFuso(agora);

    form.reset();
    incluirHorario.checked = false;
    gps.resetar();
    limparErros();
    mostrarAviso(aviso, "");
    horaInicioInput.value = formatarDataHoraExata(agora);

    sessao = {
      id: `e${iniciadoEm}`,
      dados: lerDados(),
      iniciadoEm,
      iniciadoEmISO,
      incluirHorario: false,
      incluirGps: false,
      posicao: null,
      pausas: 0,
      duracaoMs: 0,
    };

    gravador = new Gravador({
      sessao: sessao.id,
      aoEncerrarCamera: () => {
        if (!document.hidden) {
          finalizar("A câmera foi desligada pelo celular (ligação ou outro app). O vídeo foi salvo até aqui.", true);
        }
      },
      aoErro: (erro) => {
        console.error("Erro na gravação:", erro);
        finalizar("Aconteceu um erro na gravação. O vídeo foi salvo até aqui.", true);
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
      mostrarTelaInicio();
      mostrarAviso(avisoInicio, mensagemErroCamera(erro), true);
      return;
    }

    btnIniciar.disabled = false;
    mostrarAviso(avisoInicio, "");
    tempoGravadoMs = 0;
    pausas = 0;
    inicioTrecho = Date.now();
    definirEstadoStatus("gravando", "Gravando");
    mostrarTelaGravando();
    atualizarStatus();
    relogio = setInterval(atualizarStatus, 500);
    pedirWakeLock();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  btnIniciar.addEventListener("click", iniciarGravacao);

  form.addEventListener("submit", (evento) => {
    evento.preventDefault();
    if (!gravador || finalizando || !validar()) {
      return;
    }
    finalizar();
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
        finalizar("O celular desligou a câmera enquanto você estava fora da página. O vídeo foi salvo até a pausa.", true);
      }
    }
  });

  window.addEventListener("beforeunload", (evento) => {
    if (gravador) {
      evento.preventDefault();
      evento.returnValue = "";
    }
  });

  async function finalizar(motivo, ignorarValidacao = false) {
    if (!gravador || finalizando) {
      return;
    }

    if (!ignorarValidacao && !validar()) {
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
      mostrarTelaInicio();
      mostrarAviso(avisoInicio, 'Não consegui montar o vídeo. Recarregue a página e use "Recuperar".', true);
      return;
    }

    const fim = new Date();
    gravador = null;
    sessao.dados = lerDados();
    sessao.duracaoMs = tempoGravadoMs;
    sessao.pausas = pausas;
    sessao.incluirHorario = incluirHorario.checked;
    sessao.incluirGps = gps.ativo();
    sessao.posicao = gps.ativo() ? (gps.obterPosicao() || sessao.posicao) : null;
    sessao.finalizadoEm = fim.getTime();
    sessao.finalizadoEmISO = formatarIsoComFuso(fim);
    await EntregaArmazenamento.salvarSessao(sessao).catch(() => {});

    finalizando = false;
    status.hidden = true;
    mostrarTelaResultado(sessao, video, motivo);
  }

  async function cancelar() {
    if (!gravador || finalizando) {
      return;
    }

    finalizando = true;
    clearInterval(relogio);
    liberarWakeLock();
    gps.parar();

    const id = sessao.id;
    await gravador.parar().catch(() => {});
    await EntregaArmazenamento.apagarSessao(id).catch(() => {});

    gravador = null;
    sessao = null;
    inicioTrecho = null;
    finalizando = false;
    form.reset();
    limparErros();
    localStorage.removeItem(RASCUNHO_KEY);
    mostrarTelaInicio();
    mostrarAviso(avisoInicio, "Gravação descartada.");
  }

  confirmarComDoisToques(btnCancelar, "Toque de novo para descartar", cancelar);

  confirmarComDoisToques($("btn-nova"), "Toque de novo: apaga este vídeo do app", async () => {
    const atual = resultadoView.obterAtual();
    if (atual) {
      await EntregaArmazenamento.apagarSessao(atual.sessaoId).catch(() => {});
      resultadoView.limpar();
    }

    sessao = null;
    form.reset();
    limparErros();
    localStorage.removeItem(RASCUNHO_KEY);
    mostrarAviso(avisoInicio, "");
    mostrarAviso(aviso, "");
    await verificarPendentes();
    if (pendente) {
      mostrarTelaInicio();
      return;
    }
    iniciarGravacao();
  });

  /* ---------- recuperação ---------- */

  async function verificarPendentes() {
    let sessoes = [];

    try {
      sessoes = await EntregaArmazenamento.listarSessoes();
    } catch {
      return;
    }

    const atual = resultadoView.obterAtual();
    sessoes = sessoes.filter((s) => !atual || s.id !== atual.sessaoId);
    pendente = sessoes.sort((a, b) => b.iniciadoEm - a.iniciadoEm)[0] || null;

    if (!pendente || gravador) {
      cardRecuperar.hidden = true;
      return;
    }

    const quando = formatarDataHoraExata(pendente.finalizadoEm || pendente.iniciadoEm);
    const situacao = pendente.finalizadoEm ? "finalizada" : "interrompida";
    const titulo = (pendente.dados && pendente.dados.recebedor) || "Entrega";
    recuperarTexto.textContent = `${titulo} · ${quando} (${situacao})`;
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
      pendente.finalizadoEmISO = formatarIsoComFuso(new Date(pendente.finalizadoEm));
      await EntregaArmazenamento.salvarSessao(pendente).catch(() => {});
    }

    const bruto = new Blob(pedacos, { type: "video/mp4" });
    const videoRecuperado = window.Mp4Fix
      ? await window.Mp4Fix.defragmentarBlob(bruto)
      : bruto;

    sessao = pendente;
    pendente = null;
    mostrarTelaResultado(
      sessao,
      videoRecuperado,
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

  (async () => {
    await verificarPendentes();
    if (pendente) {
      mostrarTelaInicio();
      return;
    }
    iniciarGravacao();
  })();

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
      navigator.serviceWorker.register("../service-worker.js").catch((erro) => {
        console.warn("Falha ao registrar o Service Worker:", erro);
      });
    });
  }
})();
