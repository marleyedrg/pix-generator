// Tela de resultado e compartilhamento da página "Registrar entrega".
(function (global) {
  function criarResultado({
    avisoEl,
    resumoInicioEl,
    resumoFimEl,
    videoEl,
    textoEl,
    feedbackEl,
    btnCompartilharEl,
    btnBaixarEl,
    btnCopiarEl,
    mostrarAviso,
  }) {
    const { formatarDataHoraExata, nomeArquivo, montarTexto } = global.EntregaFormatacao;
    let atual = null;

    function mostrarFeedback(texto, erro = false) {
      feedbackEl.textContent = texto;
      feedbackEl.classList.toggle("aviso--erro", erro);
      feedbackEl.hidden = false;
      clearTimeout(feedbackEl._timer);
      feedbackEl._timer = setTimeout(() => {
        feedbackEl.hidden = true;
      }, 6000);
    }

    async function copiarTexto(texto) {
      try {
        await navigator.clipboard.writeText(texto);
        return true;
      } catch {
        textoEl.select();
        try {
          return document.execCommand("copy");
        } catch {
          return false;
        }
      }
    }

    function baixarVideo() {
      const link = document.createElement("a");
      link.href = atual.url;
      link.download = atual.nome;
      document.body.appendChild(link);
      link.click();
      link.remove();
    }

    function mostrar(s, video, motivo) {
      if (atual && atual.url) {
        URL.revokeObjectURL(atual.url);
      }

      atual = {
        sessaoId: s.id,
        blob: video,
        nome: nomeArquivo(s),
        texto: montarTexto(s),
        url: URL.createObjectURL(video),
      };

      resumoInicioEl.value = formatarDataHoraExata(s.iniciadoEm);
      resumoFimEl.value = formatarDataHoraExata(s.finalizadoEm || s.iniciadoEm);
      videoEl.src = atual.url;
      textoEl.value = atual.texto;

      if (video.size === 0) {
        mostrarAviso(
          avisoEl,
          "Não há vídeo salvo desta entrega: o Chrome só entrega o .mp4 quando a gravação é finalizada, e ela foi interrompida antes. O texto está pronto para enviar.",
          true
        );
      } else {
        mostrarAviso(avisoEl, motivo || "", Boolean(motivo));
      }
    }

    function limpar() {
      if (atual && atual.url) {
        URL.revokeObjectURL(atual.url);
      }
      videoEl.removeAttribute("src");
      atual = null;
    }

    btnCompartilharEl.addEventListener("click", async () => {
      if (!atual) {
        return;
      }

      const copiado = copiarTexto(atual.texto);
      const arquivo = new File([atual.blob], atual.nome, { type: "video/mp4" });

      if (navigator.canShare && navigator.canShare({ files: [arquivo] })) {
        try {
          await navigator.share({ files: [arquivo], text: atual.texto });
          await copiado;
          mostrarFeedback("Texto copiado. Se a mensagem não aparecer no WhatsApp, é só colar na conversa.");
        } catch (erro) {
          if (erro.name !== "AbortError") {
            mostrarFeedback('Não consegui compartilhar. Use "Baixar vídeo" e "Copiar texto".', true);
          }
        }
        return;
      }

      baixarVideo();
      await copiado;
      mostrarFeedback("Este navegador não envia arquivos direto. Baixei o vídeo e copiei o texto.");
    });

    btnBaixarEl.addEventListener("click", () => {
      if (atual) {
        baixarVideo();
      }
    });

    btnCopiarEl.addEventListener("click", async () => {
      if (atual && (await copiarTexto(atual.texto))) {
        mostrarFeedback("Texto copiado!");
      }
    });

    return {
      mostrar,
      limpar,
      obterAtual: () => atual,
    };
  }

  global.EntregaResultado = { criarResultado };
})(window);
