function field(id, value) {
  const len = String(value.length).padStart(2, "0");
  return id + len + value;
}

function sanitizeAscii(text, maxLength) {
  const clean = (text || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7E]/g, "")
    .trim();

  return typeof maxLength === "number" ? clean.slice(0, maxLength) : clean;
}

function normalizePixKey(raw) {
  const trimmed = (raw || "").trim();

  if (!trimmed) {
    throw new Error("Informe a chave PIX");
  }

  // Chave aleatória (UUID/EVP)
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(trimmed)) {
    return trimmed;
  }

  // E-mail
  if (trimmed.includes("@")) {
    return trimmed.toLowerCase();
  }

  // Telefone internacional com +
  if (trimmed.startsWith("+")) {
    return "+" + trimmed.replace(/\D/g, "");
  }

  const digits = trimmed.replace(/\D/g, "");

  // Telefone brasileiro com parênteses (ex: (11) 99999-9999)
  if (/[()]/.test(trimmed) && (digits.length === 10 || digits.length === 11)) {
    return "+55" + digits;
  }

  // CPF (11 dígitos) ou CNPJ (14 dígitos), com ou sem máscara
  if (/^[\d.\-/\s]+$/.test(trimmed) && (digits.length === 11 || digits.length === 14)) {
    return digits;
  }

  return trimmed;
}

function crc16(data) {
  let crc = 0xffff;

  for (let i = 0; i < data.length; i++) {
    crc ^= (data.charCodeAt(i) & 0xff) << 8;

    for (let j = 0; j < 8; j++) {
      if (crc & 0x8000) {
        crc = (crc << 1) ^ 0x1021;
      } else {
        crc <<= 1;
      }
    }

    crc &= 0xffff;
  }

  return crc;
}

function formatAmount(raw) {
  const normalized = raw
    .replace(/\s/g, "")
    .replace(/\./g, "")
    .replace(",", ".");

  const value = parseFloat(normalized);

  if (Number.isNaN(value) || value <= 0) {
    throw new Error("Valor inválido");
  }

  return value.toFixed(2);
}

function normalizeReference(raw) {
  if (!raw || !raw.trim()) {
    return "***";
  }

  const sanitized = sanitizeAscii(raw)
    .replace(/[^A-Za-z0-9]/g, "")
    .slice(0, 25);

  if (!sanitized) {
    return null;
  }

  return sanitized;
}

function buildPixPayload({ key, amount, description, reference, city }) {
  let payload = "";

  payload += field("00", "01");

  let merchantAccount = "";
  merchantAccount += field("00", "br.gov.bcb.pix");
  merchantAccount += field("01", normalizePixKey(key));

  const cleanDescription = sanitizeAscii(description);
  if (cleanDescription) {
    const maxDescriptionLen = 99 - merchantAccount.length - 4;
    if (maxDescriptionLen > 0) {
      merchantAccount += field("02", cleanDescription.slice(0, maxDescriptionLen));
    }
  }

  payload += field("26", merchantAccount);
  payload += field("52", "0000");
  payload += field("53", "986");
  payload += field("54", formatAmount(amount));
  payload += field("58", "BR");
  payload += field("59", "PIX");

  const merchantCity = sanitizeAscii(city, 15).toUpperCase() || "BRASIL";
  payload += field("60", merchantCity);

  const txid = normalizeReference(reference);

  if (txid === null) {
    throw new Error("Referência inválida. Use apenas letras e números.");
  }

  payload += field("62", field("05", txid));
  payload += "6304";

  const checksum = crc16(payload);
  payload += checksum.toString(16).toUpperCase().padStart(4, "0");

  return payload;
}
