// Gravador da entrega: câmera traseira + microfone em .mp4.
// Sem timeslice no start(): passar timeslice faz o Chrome gerar MP4 fragmentado
// (fMP4), que o WhatsApp costuma cortar para poucos segundos ao compartilhar.
// Sem timeslice, o navegador entrega um único .mp4 completo com a duração real
// no cabeçalho (moov) ao parar a gravação, e o resultado é salvo no IndexedDB.
(function () {
  const DB_NOME = "entrega-gravacoes";
  const DB_VERSAO = 1;

  // Ordem de preferência: H.264 + AAC é o que o WhatsApp aceita melhor.
  const MIMES_MP4 = [
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4;codecs=avc1,mp4a.40.2",
    "video/mp4;codecs=avc1,opus",
    "video/mp4",
  ];

  let bancoPromise = null;

  function banco() {
    if (!bancoPromise) {
      bancoPromise = new Promise((resolve, reject) => {
        const req = indexedDB.open(DB_NOME, DB_VERSAO);

        req.onupgradeneeded = () => {
          const db = req.result;

          if (!db.objectStoreNames.contains("sessoes")) {
            db.createObjectStore("sessoes", { keyPath: "id" });
          }

          if (!db.objectStoreNames.contains("pedacos")) {
            const pedacos = db.createObjectStore("pedacos", { autoIncrement: true });
            pedacos.createIndex("sessao", "sessao");
          }
        };

        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
    }

    return bancoPromise;
  }

  function transacao(stores, modo, operacao) {
    return banco().then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(stores, modo);
          const req = operacao(tx);

          tx.oncomplete = () => resolve(req ? req.result : undefined);
          tx.onerror = () => reject(tx.error);
          tx.onabort = () => reject(tx.error);
        })
    );
  }

  const Armazenamento = {
    salvarSessao(sessao) {
      return transacao("sessoes", "readwrite", (tx) => tx.objectStore("sessoes").put(sessao));
    },

    listarSessoes() {
      return transacao("sessoes", "readonly", (tx) => tx.objectStore("sessoes").getAll());
    },

    adicionarPedaco(sessao, blob) {
      return transacao("pedacos", "readwrite", (tx) =>
        tx.objectStore("pedacos").add({ sessao, blob })
      );
    },

    lerPedacos(sessao) {
      return transacao("pedacos", "readonly", (tx) =>
        tx.objectStore("pedacos").index("sessao").getAll(IDBKeyRange.only(sessao))
      ).then((itens) => (itens || []).map((item) => item.blob));
    },

    apagarSessao(id) {
      return transacao(["sessoes", "pedacos"], "readwrite", (tx) => {
        tx.objectStore("sessoes").delete(id);

        const pedacos = tx.objectStore("pedacos");
        const cursor = pedacos.index("sessao").openKeyCursor(IDBKeyRange.only(id));

        cursor.onsuccess = () => {
          const atual = cursor.result;

          if (atual) {
            pedacos.delete(atual.primaryKey);
            atual.continue();
          }
        };

        return null;
      });
    },
  };

  class Gravador {
    constructor({ sessao, aoEncerrarCamera, aoErro }) {
      this.sessao = sessao;
      this.aoEncerrarCamera = aoEncerrarCamera;
      this.aoErro = aoErro;
      this.estado = "parado";
      this.bytes = 0;
      this.mime = null;
      this.stream = null;
      this.recorder = null;
      this.gravacoesPendentes = Promise.resolve();
    }

    static escolherMime() {
      if (!("MediaRecorder" in window) || typeof MediaRecorder.isTypeSupported !== "function") {
        return null;
      }

      return MIMES_MP4.find((mime) => MediaRecorder.isTypeSupported(mime)) || null;
    }

    async iniciar() {
      this.mime = Gravador.escolherMime();

      if (!this.mime) {
        const erro = new Error("Este navegador não grava .mp4");
        erro.name = "SemMp4Error";
        throw erro;
      }

      this.stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: "environment" },
          width: { ideal: 848 },
          height: { ideal: 480 },
          frameRate: { ideal: 30 },
        },
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          sampleRate: { ideal: 48000 },
        },
      });

      this.stream.getTracks().forEach((track) => {
        track.addEventListener("ended", () => {
          if (this.estado !== "parado" && this.aoEncerrarCamera) {
            this.aoEncerrarCamera(track.kind);
          }
        });
      });

      this.recorder = new MediaRecorder(this.stream, {
        mimeType: this.mime,
        videoBitsPerSecond: 600000,
        videoBitrateMode: "variable",
        audioBitsPerSecond: 128000,
      });

      this.recorder.ondataavailable = (evento) => {
        if (!evento.data || evento.data.size === 0) {
          return;
        }

        const pedaco = evento.data;
        this.bytes += pedaco.size;
        this.gravacoesPendentes = this.gravacoesPendentes
          .then(() => Armazenamento.adicionarPedaco(this.sessao, pedaco))
          .catch((erro) => {
            if (this.aoErro) {
              this.aoErro(erro);
            }
          });
      };

      this.recorder.onerror = (evento) => {
        if (this.aoErro) {
          this.aoErro(evento.error || evento);
        }
      };

      this.recorder.start();
      this.estado = "gravando";
    }

    cameraViva() {
      return Boolean(this.stream) && this.stream.getTracks().every((track) => track.readyState === "live");
    }

    pausar() {
      if (this.recorder && this.recorder.state === "recording") {
        this.recorder.pause();
        this.estado = "pausado";
      }
    }

    // Retorna false quando o celular desligou a câmera durante a pausa.
    retomar() {
      if (!this.recorder || this.recorder.state !== "paused") {
        return this.estado === "gravando";
      }

      if (!this.cameraViva()) {
        return false;
      }

      this.recorder.resume();
      this.estado = "gravando";
      return true;
    }

    parar() {
      return new Promise((resolve, reject) => {
        const montarVideo = async () => {
          try {
            this.liberar();
            await this.gravacoesPendentes;
            const pedacos = await Armazenamento.lerPedacos(this.sessao);
            const bruto = new Blob(pedacos, { type: "video/mp4" });
            const video = window.Mp4Fix
              ? await window.Mp4Fix.defragmentarBlob(bruto)
              : bruto;
            resolve(video);
          } catch (erro) {
            reject(erro);
          }
        };

        if (!this.recorder || this.recorder.state === "inactive") {
          montarVideo();
          return;
        }

        this.recorder.addEventListener("stop", montarVideo, { once: true });
        this.recorder.stop();
      });
    }

    liberar() {
      this.estado = "parado";

      if (this.stream) {
        this.stream.getTracks().forEach((track) => track.stop());
      }
    }
  }

  window.Gravador = Gravador;
  window.EntregaArmazenamento = Armazenamento;
})();
