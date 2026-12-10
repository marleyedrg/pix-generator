// Converte MP4 fragmentado (fMP4, gerado pelo MediaRecorder do Chrome) em MP4
// padrão não fragmentado com moov no início (faststart) e duração real.
// Se o vídeo já for MP4 padrão (ex.: Safari), devolve o arquivo original intacto.
(function (root) {
  function lerAscii(bytes, offset, len) {
    let s = "";
    for (let i = 0; i < len; i++) {
      s += String.fromCharCode(bytes[offset + i]);
    }
    return s;
  }

  function escreverAscii(view, offset, str) {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  }

  function lerUint64(view, offset) {
    const hi = view.getUint32(offset);
    const lo = view.getUint32(offset + 4);
    return hi * 4294967296 + lo;
  }

  function escreverUint64(view, offset, valor) {
    const hi = Math.floor(valor / 4294967296);
    const lo = valor >>> 0;
    view.setUint32(offset, hi);
    view.setUint32(offset + 4, lo);
  }

  function iterarBoxes(bytes, view, inicio, fim) {
    const boxes = [];
    let pos = inicio;

    while (pos + 8 <= fim) {
      let tamanho = view.getUint32(pos);
      const tipo = lerAscii(bytes, pos + 4, 4);
      let headerSize = 8;

      if (tamanho === 1) {
        if (pos + 16 > fim) break;
        tamanho = lerUint64(view, pos + 8);
        headerSize = 16;
      } else if (tamanho === 0) {
        tamanho = fim - pos;
      }

      if (tamanho < headerSize || pos + tamanho > fim) {
        break;
      }

      boxes.push({
        tipo,
        inicio: pos,
        dados: pos + headerSize,
        fim: pos + tamanho,
        tamanho,
      });

      pos += tamanho;
    }

    return boxes;
  }

  function acharBox(boxes, tipo) {
    return boxes.find((b) => b.tipo === tipo) || null;
  }

  function montarBox(tipo, partes) {
    let tamanhoDados = 0;
    for (let i = 0; i < partes.length; i++) {
      tamanhoDados += partes[i].byteLength;
    }

    const total = 8 + tamanhoDados;
    const out = new Uint8Array(total);
    const view = new DataView(out.buffer);
    view.setUint32(0, total);
    escreverAscii(view, 4, tipo);

    let offset = 8;
    for (let i = 0; i < partes.length; i++) {
      out.set(partes[i], offset);
      offset += partes[i].byteLength;
    }

    return out;
  }

  function montarFtyp() {
    const out = new Uint8Array(32);
    const view = new DataView(out.buffer);
    view.setUint32(0, 32);
    escreverAscii(view, 4, "ftyp");
    escreverAscii(view, 8, "isom");
    view.setUint32(12, 0x200);
    escreverAscii(view, 16, "isom");
    escreverAscii(view, 20, "iso2");
    escreverAscii(view, 24, "avc1");
    escreverAscii(view, 28, "mp41");
    return out;
  }

  function montarStts(samples) {
    const entradas = [];
    for (let i = 0; i < samples.length; i++) {
      const dur = samples[i].duration >>> 0;
      if (entradas.length > 0 && entradas[entradas.length - 1].dur === dur) {
        entradas[entradas.length - 1].count++;
      } else {
        entradas.push({ count: 1, dur });
      }
    }

    const body = new Uint8Array(8 + entradas.length * 8);
    const view = new DataView(body.buffer);
    view.setUint32(4, entradas.length);

    for (let i = 0; i < entradas.length; i++) {
      view.setUint32(8 + i * 8, entradas[i].count);
      view.setUint32(12 + i * 8, entradas[i].dur);
    }

    return montarBox("stts", [body]);
  }

  function montarCtts(samples) {
    let temCto = false;
    let temNegativo = false;
    for (let i = 0; i < samples.length; i++) {
      if (samples[i].cto !== 0) {
        temCto = true;
        if (samples[i].cto < 0) temNegativo = true;
      }
    }
    if (!temCto) return null;

    const entradas = [];
    for (let i = 0; i < samples.length; i++) {
      const cto = samples[i].cto;
      if (entradas.length > 0 && entradas[entradas.length - 1].cto === cto) {
        entradas[entradas.length - 1].count++;
      } else {
        entradas.push({ count: 1, cto });
      }
    }

    const body = new Uint8Array(8 + entradas.length * 8);
    const view = new DataView(body.buffer);
    view.setUint8(0, temNegativo ? 1 : 0);
    view.setUint32(4, entradas.length);

    for (let i = 0; i < entradas.length; i++) {
      view.setUint32(8 + i * 8, entradas[i].count);
      if (temNegativo) {
        view.setInt32(12 + i * 8, entradas[i].cto);
      } else {
        view.setUint32(12 + i * 8, entradas[i].cto >>> 0);
      }
    }

    return montarBox("ctts", [body]);
  }

  function montarStss(samples) {
    const syncs = [];
    for (let i = 0; i < samples.length; i++) {
      if (samples[i].isSync) {
        syncs.push(i + 1);
      }
    }

    if (syncs.length === 0 || syncs.length === samples.length) {
      return null;
    }

    const body = new Uint8Array(8 + syncs.length * 4);
    const view = new DataView(body.buffer);
    view.setUint32(4, syncs.length);

    for (let i = 0; i < syncs.length; i++) {
      view.setUint32(8 + i * 4, syncs[i]);
    }

    return montarBox("stss", [body]);
  }

  function montarStsc(chunksTrack) {
    const entradas = [];
    for (let i = 0; i < chunksTrack.length; i++) {
      const spc = chunksTrack[i].sampleCount;
      const sdi = chunksTrack[i].sampleDescriptionIndex || 1;
      const anterior = entradas[entradas.length - 1];
      if (!anterior || anterior.spc !== spc || anterior.sdi !== sdi) {
        entradas.push({ firstChunk: i + 1, spc, sdi });
      }
    }

    const body = new Uint8Array(8 + entradas.length * 12);
    const view = new DataView(body.buffer);
    view.setUint32(4, entradas.length);

    for (let i = 0; i < entradas.length; i++) {
      const base = 8 + i * 12;
      view.setUint32(base, entradas[i].firstChunk);
      view.setUint32(base + 4, entradas[i].spc);
      view.setUint32(base + 8, entradas[i].sdi);
    }

    return montarBox("stsc", [body]);
  }

  function montarStsz(samples) {
    const body = new Uint8Array(12 + samples.length * 4);
    const view = new DataView(body.buffer);
    view.setUint32(4, 0);
    view.setUint32(8, samples.length);

    for (let i = 0; i < samples.length; i++) {
      view.setUint32(12 + i * 4, samples[i].size);
    }

    return montarBox("stsz", [body]);
  }

  function montarStco(chunksTrack, mdatDataStart) {
    const body = new Uint8Array(8 + chunksTrack.length * 4);
    const view = new DataView(body.buffer);
    view.setUint32(4, chunksTrack.length);

    for (let i = 0; i < chunksTrack.length; i++) {
      view.setUint32(8 + i * 4, (mdatDataStart + chunksTrack[i].relativeOffset) >>> 0);
    }

    return montarBox("stco", [body]);
  }

  function atualizarDuracaoMvhd(bytes, mvhdBox, novaDuracao) {
    const copia = bytes.slice(mvhdBox.inicio, mvhdBox.fim);
    const view = new DataView(copia.buffer);
    const header = mvhdBox.dados - mvhdBox.inicio;
    const version = view.getUint8(header);

    if (version === 1) {
      escreverUint64(view, header + 24, novaDuracao);
    } else {
      view.setUint32(header + 16, Math.min(novaDuracao, 0xffffffff) >>> 0);
    }

    return copia;
  }

  function atualizarDuracaoTkhd(bytes, tkhdBox, novaDuracao) {
    const copia = bytes.slice(tkhdBox.inicio, tkhdBox.fim);
    const view = new DataView(copia.buffer);
    const header = tkhdBox.dados - tkhdBox.inicio;
    const version = view.getUint8(header);

    if (version === 1) {
      escreverUint64(view, header + 28, novaDuracao);
    } else {
      view.setUint32(header + 20, Math.min(novaDuracao, 0xffffffff) >>> 0);
    }

    return copia;
  }

  function atualizarDuracaoMdhd(bytes, mdhdBox, novaDuracao) {
    const copia = bytes.slice(mdhdBox.inicio, mdhdBox.fim);
    const view = new DataView(copia.buffer);
    const header = mdhdBox.dados - mdhdBox.inicio;
    const version = view.getUint8(header);

    if (version === 1) {
      escreverUint64(view, header + 24, novaDuracao);
    } else {
      view.setUint32(header + 16, Math.min(novaDuracao, 0xffffffff) >>> 0);
    }

    return copia;
  }

  function defragmentarPartes(bytes) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const topBoxes = iterarBoxes(bytes, view, 0, bytes.byteLength);

    const moovBox = acharBox(topBoxes, "moov");
    const moofBoxes = topBoxes.filter((b) => b.tipo === "moof");

    if (!moovBox || moofBoxes.length === 0) {
      return null;
    }

    const moovFilhos = iterarBoxes(bytes, view, moovBox.dados, moovBox.fim);
    const mvhdBox = acharBox(moovFilhos, "mvhd");
    if (!mvhdBox) return null;

    const mvhdVersion = view.getUint8(mvhdBox.dados);
    const movieTimescale =
      mvhdVersion === 1 ? view.getUint32(mvhdBox.dados + 20) : view.getUint32(mvhdBox.dados + 12);

    // Lê defaults dos trex dentro de mvex
    const trexPorTrack = new Map();
    const mvexBox = acharBox(moovFilhos, "mvex");
    if (mvexBox) {
      const mvexFilhos = iterarBoxes(bytes, view, mvexBox.dados, mvexBox.fim);
      for (const filho of mvexFilhos) {
        if (filho.tipo !== "trex") continue;
        const d = filho.dados;
        const trackId = view.getUint32(d + 4);
        trexPorTrack.set(trackId, {
          sampleDescriptionIndex: view.getUint32(d + 8),
          sampleDuration: view.getUint32(d + 12),
          sampleSize: view.getUint32(d + 16),
          sampleFlags: view.getUint32(d + 20),
        });
      }
    }

    // Mapeia metadados de cada trak
    const tracks = new Map();
    const traksBoxes = moovFilhos.filter((b) => b.tipo === "trak");

    for (const trakBox of traksBoxes) {
      const trakFilhos = iterarBoxes(bytes, view, trakBox.dados, trakBox.fim);
      const tkhdBox = acharBox(trakFilhos, "tkhd");
      const mdiaBox = acharBox(trakFilhos, "mdia");
      if (!tkhdBox || !mdiaBox) continue;

      const tkhdVersion = view.getUint8(tkhdBox.dados);
      const trackId =
        tkhdVersion === 1 ? view.getUint32(tkhdBox.dados + 20) : view.getUint32(tkhdBox.dados + 12);

      const mdiaFilhos = iterarBoxes(bytes, view, mdiaBox.dados, mdiaBox.fim);
      const mdhdBox = acharBox(mdiaFilhos, "mdhd");
      const hdlrBox = acharBox(mdiaFilhos, "hdlr");
      const minfBox = acharBox(mdiaFilhos, "minf");
      if (!mdhdBox || !minfBox) continue;

      const mdhdVersion = view.getUint8(mdhdBox.dados);
      const timescale =
        mdhdVersion === 1 ? view.getUint32(mdhdBox.dados + 20) : view.getUint32(mdhdBox.dados + 12);

      const handlerType = hdlrBox ? lerAscii(bytes, hdlrBox.dados + 8, 4) : "";

      const minfFilhos = iterarBoxes(bytes, view, minfBox.dados, minfBox.fim);
      const stblBox = acharBox(minfFilhos, "stbl");
      if (!stblBox) continue;

      const stblFilhos = iterarBoxes(bytes, view, stblBox.dados, stblBox.fim);
      const stsdBox = acharBox(stblFilhos, "stsd");
      if (!stsdBox) continue;

      tracks.set(trackId, {
        trackId,
        timescale,
        handlerType,
        trakBox,
        trakFilhos,
        tkhdBox,
        mdiaBox,
        mdiaFilhos,
        mdhdBox,
        minfBox,
        minfFilhos,
        stblBox,
        stsdBox,
        samples: [],
        chunks: [],
      });
    }

    // Extrai todos os samples de todos os moof/traf/trun
    const mdatSlices = [];
    let mdatRelativeOffset = 0;

    for (const moofBox of moofBoxes) {
      const moofFilhos = iterarBoxes(bytes, view, moofBox.dados, moofBox.fim);

      for (const trafBox of moofFilhos) {
        if (trafBox.tipo !== "traf") continue;
        const trafFilhos = iterarBoxes(bytes, view, trafBox.dados, trafBox.fim);
        const tfhdBox = acharBox(trafFilhos, "tfhd");
        if (!tfhdBox) continue;

        let p = tfhdBox.dados;
        const tfhdFlags = view.getUint32(p) & 0x00ffffff;
        p += 4;
        const trackId = view.getUint32(p);
        p += 4;

        const track = tracks.get(trackId);
        if (!track) continue;

        const trex = trexPorTrack.get(trackId) || {
          sampleDescriptionIndex: 1,
          sampleDuration: 0,
          sampleSize: 0,
          sampleFlags: 0,
        };

        let baseDataOffset = moofBox.inicio;
        if (tfhdFlags & 0x000001) {
          baseDataOffset = lerUint64(view, p);
          p += 8;
        }

        let sampleDescriptionIndex = trex.sampleDescriptionIndex || 1;
        if (tfhdFlags & 0x000002) {
          sampleDescriptionIndex = view.getUint32(p);
          p += 4;
        }

        let defaultSampleDuration = trex.sampleDuration;
        if (tfhdFlags & 0x000008) {
          defaultSampleDuration = view.getUint32(p);
          p += 4;
        }

        let defaultSampleSize = trex.sampleSize;
        if (tfhdFlags & 0x000010) {
          defaultSampleSize = view.getUint32(p);
          p += 4;
        }

        let defaultSampleFlags = trex.sampleFlags;
        if (tfhdFlags & 0x000020) {
          defaultSampleFlags = view.getUint32(p);
          p += 4;
        }

        let trunImplicitOffset = baseDataOffset;

        for (const trunBox of trafFilhos) {
          if (trunBox.tipo !== "trun") continue;
          let tp = trunBox.dados;
          const trunVersion = view.getUint8(tp);
          const trunFlags = view.getUint32(tp) & 0x00ffffff;
          tp += 4;

          const sampleCount = view.getUint32(tp);
          tp += 4;

          let dataOffset;
          if (trunFlags & 0x000001) {
            dataOffset = baseDataOffset + view.getInt32(tp);
            tp += 4;
          } else {
            dataOffset = trunImplicitOffset;
          }

          let firstSampleFlags = null;
          if (trunFlags & 0x000004) {
            firstSampleFlags = view.getUint32(tp);
            tp += 4;
          }

          if (sampleCount === 0) continue;

          const chunkStartSrc = dataOffset;
          let chunkSize = 0;

          for (let i = 0; i < sampleCount; i++) {
            const duration = trunFlags & 0x000100 ? view.getUint32(tp) : defaultSampleDuration;
            if (trunFlags & 0x000100) tp += 4;

            const size = trunFlags & 0x000200 ? view.getUint32(tp) : defaultSampleSize;
            if (trunFlags & 0x000200) tp += 4;

            let flags;
            if (trunFlags & 0x000400) {
              flags = view.getUint32(tp);
              tp += 4;
            } else if (i === 0 && firstSampleFlags !== null) {
              flags = firstSampleFlags;
            } else {
              flags = defaultSampleFlags;
            }

            let cto = 0;
            if (trunFlags & 0x000800) {
              cto = trunVersion === 0 ? view.getUint32(tp) : view.getInt32(tp);
              tp += 4;
            }

            const isSync = (flags & 0x00010000) === 0;
            track.samples.push({ size, duration, cto, isSync });
            chunkSize += size;
          }

          if (chunkStartSrc < 0 || chunkStartSrc + chunkSize > bytes.byteLength) {
            return null;
          }

          track.chunks.push({
            relativeOffset: mdatRelativeOffset,
            sampleCount,
            sampleDescriptionIndex,
          });

          mdatSlices.push(bytes.subarray(chunkStartSrc, chunkStartSrc + chunkSize));
          mdatRelativeOffset += chunkSize;
          trunImplicitOffset = chunkStartSrc + chunkSize;
        }
      }
    }

    if (mdatRelativeOffset === 0) {
      return null;
    }

    // Calcula duração total de cada track e do filme
    let maxMovieDuration = 0;
    for (const track of tracks.values()) {
      let totalTrackDur = 0;
      for (let i = 0; i < track.samples.length; i++) {
        totalTrackDur += track.samples[i].duration;
      }
      track.totalDuration = totalTrackDur;
      track.movieDuration =
        track.timescale > 0
          ? Math.round((totalTrackDur / track.timescale) * movieTimescale)
          : 0;
      if (track.movieDuration > maxMovieDuration) {
        maxMovieDuration = track.movieDuration;
      }
    }

    function construirMoov(mdatDataStart) {
      const partesMoov = [];

      for (const filho of moovFilhos) {
        if (filho.tipo === "mvex") {
          continue;
        }

        if (filho.tipo === "mvhd") {
          partesMoov.push(atualizarDuracaoMvhd(bytes, filho, maxMovieDuration));
          continue;
        }

        if (filho.tipo === "trak") {
          const track = Array.from(tracks.values()).find((t) => t.trakBox === filho);
          if (!track || track.samples.length === 0) {
            continue;
          }

          const stblPartes = [
            bytes.subarray(track.stsdBox.inicio, track.stsdBox.fim),
            montarStts(track.samples),
          ];

          const ctts = montarCtts(track.samples);
          if (ctts) stblPartes.push(ctts);

          if (track.handlerType === "vide") {
            const stss = montarStss(track.samples);
            if (stss) stblPartes.push(stss);
          }

          stblPartes.push(montarStsc(track.chunks));
          stblPartes.push(montarStsz(track.samples));
          stblPartes.push(montarStco(track.chunks, mdatDataStart));

          const novoStbl = montarBox("stbl", stblPartes);

          const minfPartes = track.minfFilhos.map((b) =>
            b === track.stblBox ? novoStbl : bytes.subarray(b.inicio, b.fim)
          );
          const novoMinf = montarBox("minf", minfPartes);

          const mdiaPartes = track.mdiaFilhos.map((b) => {
            if (b === track.mdhdBox) {
              return atualizarDuracaoMdhd(bytes, b, track.totalDuration);
            }
            if (b === track.minfBox) {
              return novoMinf;
            }
            return bytes.subarray(b.inicio, b.fim);
          });
          const novoMdia = montarBox("mdia", mdiaPartes);

          const trakPartes = track.trakFilhos.map((b) => {
            if (b === track.tkhdBox) {
              return atualizarDuracaoTkhd(bytes, b, track.movieDuration);
            }
            if (b === track.mdiaBox) {
              return novoMdia;
            }
            return bytes.subarray(b.inicio, b.fim);
          });

          partesMoov.push(montarBox("trak", trakPartes));
          continue;
        }

        partesMoov.push(bytes.subarray(filho.inicio, filho.fim));
      }

      return montarBox("moov", partesMoov);
    }

    const ftyp = montarFtyp();
    const moovTemp = construirMoov(0);
    const mdatHeaderSize = 8;
    const mdatDataStart = ftyp.byteLength + moovTemp.byteLength + mdatHeaderSize;
    const moov = construirMoov(mdatDataStart);

    const mdatHeader = new Uint8Array(8);
    const mdatView = new DataView(mdatHeader.buffer);
    mdatView.setUint32(0, mdatHeaderSize + mdatRelativeOffset);
    escreverAscii(mdatView, 4, "mdat");

    return [ftyp, moov, mdatHeader, ...mdatSlices];
  }

  function defragmentarBuffer(bytes) {
    try {
      const partes = defragmentarPartes(bytes);
      if (!partes) return bytes;

      let total = 0;
      for (let i = 0; i < partes.length; i++) {
        total += partes[i].byteLength;
      }

      const out = new Uint8Array(total);
      let offset = 0;
      for (let i = 0; i < partes.length; i++) {
        out.set(partes[i], offset);
        offset += partes[i].byteLength;
      }
      return out;
    } catch {
      return bytes;
    }
  }

  async function defragmentarBlob(blob) {
    if (!blob || blob.size === 0) {
      return blob;
    }

    try {
      const buffer = await blob.arrayBuffer();
      const partes = defragmentarPartes(new Uint8Array(buffer));
      if (!partes) {
        return blob;
      }
      return new Blob(partes, { type: "video/mp4" });
    } catch {
      return blob;
    }
  }

  const api = { defragmentarBlob, defragmentarBuffer };

  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  } else {
    root.Mp4Fix = api;
  }
})(typeof window !== "undefined" ? window : globalThis);
