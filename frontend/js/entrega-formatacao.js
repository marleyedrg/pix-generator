// Funções puras de formatação e mensagens da página "Registrar entrega".
(function (global) {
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

  function formatarFuso(data) {
    const offsetMin = -data.getTimezoneOffset();
    const sinal = offsetMin >= 0 ? "+" : "-";
    const absMin = Math.abs(offsetMin);
    const horas = doisDigitos(Math.floor(absMin / 60));
    const minutos = doisDigitos(absMin % 60);
    return `${sinal}${horas}:${minutos}`;
  }

  function formatarIsoComFuso(data) {
    return (
      `${data.getFullYear()}-${doisDigitos(data.getMonth() + 1)}-${doisDigitos(data.getDate())}` +
      `T${doisDigitos(data.getHours())}:${doisDigitos(data.getMinutes())}:${doisDigitos(data.getSeconds())}` +
      formatarFuso(data)
    );
  }

  function formatarDataHoraExata(valor) {
    if (!valor) {
      return "";
    }
    const data = valor instanceof Date ? valor : new Date(valor);
    return (
      `${doisDigitos(data.getDate())}/${doisDigitos(data.getMonth() + 1)}/${data.getFullYear()} ` +
      `${doisDigitos(data.getHours())}:${doisDigitos(data.getMinutes())}:${doisDigitos(data.getSeconds())} ` +
      `(UTC${formatarFuso(data)})`
    );
  }

  function coordenadas(posicao) {
    return `${posicao.lat.toFixed(6)}, ${posicao.lng.toFixed(6)}`;
  }

  function linkMaps(posicao) {
    return `https://maps.google.com/?q=${posicao.lat.toFixed(6)},${posicao.lng.toFixed(6)}`;
  }

  function slug(texto) {
    return (
      (texto || "entrega")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 30) || "entrega"
    );
  }

  function nomeArquivo(s) {
    const d = new Date(s.finalizadoEm || s.iniciadoEm);
    const data = `${d.getFullYear()}${doisDigitos(d.getMonth() + 1)}${doisDigitos(d.getDate())}`;
    const hora = `${doisDigitos(d.getHours())}${doisDigitos(d.getMinutes())}${doisDigitos(d.getSeconds())}`;
    const base = (s.dados && s.dados.recebedor) || "entrega";
    return `entrega-${data}-${hora}-${slug(base)}.mp4`;
  }

  function montarTexto(s) {
    const d = s.dados || {};
    const linhas = [];

    if (d.recebedor) {
      linhas.push(`${d.recebedor} recebeu aqui no local.`);
    }

    if (s.incluirHorario) {
      linhas.push(formatarDataHoraExata(s.iniciadoEm));
      linhas.push(formatarDataHoraExata(s.finalizadoEm || s.iniciadoEm));
    }

    if (s.posicao) {
      linhas.push(linkMaps(s.posicao));
      linhas.push(`${coordenadas(s.posicao)} (±${s.posicao.precisao} m)`);
    } else if (s.incluirGps) {
      linhas.push("GPS indisponível");
    }

    return linhas.join("\n");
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

  global.EntregaFormatacao = {
    formatarTempo,
    formatarTamanho,
    formatarIsoComFuso,
    formatarDataHoraExata,
    coordenadas,
    linkMaps,
    nomeArquivo,
    montarTexto,
    mensagemErroCamera,
  };
})(window);
