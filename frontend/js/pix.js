function field(id, value) {
  const len = String(value.length).padStart(2, "0");
  return id + len + value;
}

function crc16(data) {
  let crc = 0xffff;

  for (let i = 0; i < data.length; i++) {
    crc ^= data.charCodeAt(i) << 8;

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

  const sanitized = raw.trim().replace(/[^A-Za-z0-9]/g, "").slice(0, 25);

  if (!sanitized) {
    return null;
  }

  return sanitized;
}

function buildPixPayload({ key, amount, description, reference }) {
  let payload = "";

  payload += field("00", "01");

  let merchantAccount = "";
  merchantAccount += field("00", "br.gov.bcb.pix");
  merchantAccount += field("01", key.trim());
  payload += field("26", merchantAccount);

  payload += field("52", "0000");
  payload += field("53", "986");
  payload += field("54", formatAmount(amount));
  payload += field("58", "BR");
  payload += field("59", "***");
  payload += field("60", "***");

  let additionalData = "";

  if (description && description.trim()) {
    additionalData += field("08", description.trim());
  }

  const txid = normalizeReference(reference);

  if (txid === null) {
    throw new Error("Referência inválida. Use apenas letras e números.");
  }

  additionalData += field("05", txid);
  payload += field("62", additionalData);

  payload += "6304";

  const checksum = crc16(payload);
  payload += checksum.toString(16).toUpperCase().padStart(4, "0");

  return payload;
}
