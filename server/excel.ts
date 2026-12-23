import zlib from 'node:zlib';
import type { VendorFormInput } from './types.ts';
import { isValidEmail } from './validation.ts';

export const INVITE_COLUMNS = [
  'Vendor Company Name',
  'Vendor Contact Name',
  'Vendor Email',
];

export const REGISTRATION_COLUMNS = [
  'Registered Company Name',
  'Contact Person',
  'Country',
  'Tax Registration ID (GSTIN)',
  'PAN (India)',
  'Bank Name',
  'Account Holder Name',
  'Account Number',
  'IFSC',
  'Registered Address',
];

const MAX_ZIP_ENTRIES = 200;
const MAX_UNCOMPRESSED_ENTRY = 8 * 1024 * 1024;

// --- Minimal, zero-dependency ZIP writer & reader (for .xlsx OOXML packages) ---

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function createZip(files: Array<{ name: string; content: string }>): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBuf = Buffer.from(file.name, 'utf8');
    const rawBuf = Buffer.from(file.content, 'utf8');
    const compressed = zlib.deflateRawSync(rawBuf);
    const crc = crc32(rawBuf);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // Local file header signature
    localHeader.writeUInt16LE(20, 4); // Version needed
    localHeader.writeUInt16LE(0, 6); // Flags
    localHeader.writeUInt16LE(8, 8); // Compression: DEFLATE
    localHeader.writeUInt16LE(0, 10); // Mod time
    localHeader.writeUInt16LE(0, 12); // Mod date
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // Central directory signature
    centralHeader.writeUInt16LE(20, 4); // Version made by
    centralHeader.writeUInt16LE(20, 6); // Version needed
    centralHeader.writeUInt16LE(0, 8); // Flags
    centralHeader.writeUInt16LE(8, 10); // Compression: DEFLATE
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(rawBuf.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function readZipEntries(buffer: Buffer): Map<string, Buffer> {
  // Locate End of Central Directory (EOCD)
  let eocdOffset = -1;
  const minOffset = Math.max(0, buffer.length - 65557);
  for (let i = buffer.length - 22; i >= minOffset; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('The uploaded file is not a valid .xlsx workbook.');
  }

  const entryCount = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + 16);
  if (entryCount > MAX_ZIP_ENTRIES) {
    throw new Error('Workbook contains too many internal entries.');
  }

  const entries = new Map<string, Buffer>();
  let ptr = centralDirOffset;

  for (let i = 0; i < entryCount; i += 1) {
    if (ptr + 46 > buffer.length || buffer.readUInt32LE(ptr) !== 0x02014b50) {
      throw new Error('Corrupted .xlsx archive structure.');
    }
    const method = buffer.readUInt16LE(ptr + 10);
    const compSize = buffer.readUInt32LE(ptr + 20);
    const uncompSize = buffer.readUInt32LE(ptr + 24);
    const nameLen = buffer.readUInt16LE(ptr + 28);
    const extraLen = buffer.readUInt16LE(ptr + 30);
    const commentLen = buffer.readUInt16LE(ptr + 32);
    const localOffset = buffer.readUInt32LE(ptr + 42);

    const name = buffer.subarray(ptr + 46, ptr + 46 + nameLen).toString('utf8');
    ptr += 46 + nameLen + extraLen + commentLen;

    if (uncompSize > MAX_UNCOMPRESSED_ENTRY) {
      throw new Error('Workbook sheet exceeds the maximum allowed size.');
    }
    if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== 0x04034b50) {
      continue;
    }
    const localNameLen = buffer.readUInt16LE(localOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const compData = buffer.subarray(dataStart, dataStart + compSize);

    let data: Buffer;
    if (method === 0) {
      data = compData;
    } else if (method === 8) {
      data = zlib.inflateRawSync(compData, { maxOutputLength: MAX_UNCOMPRESSED_ENTRY });
    } else {
      continue;
    }
    entries.set(name.replace(/^\/+/, ''), data);
  }

  return entries;
}

// --- XML helpers ---

function escapeXml(text: string): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function unescapeXml(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#([0-9]+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&');
}

function colIndexToLetter(index: number): string {
  let n = index + 1;
  let result = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    result = String.fromCharCode(65 + rem) + result;
    n = Math.floor((n - 1) / 26);
  }
  return result;
}

function colLetterToIndex(letters: string): number {
  let idx = 0;
  for (let i = 0; i < letters.length; i += 1) {
    idx = idx * 26 + (letters.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function buildXlsxBuffer(sheetName: string, rows: string[][]): Buffer {
  const safeSheet = escapeXml(sheetName.slice(0, 31));
  const rowXml = rows
    .map((cells, rIdx) => {
      const rNum = rIdx + 1;
      const cellXml = cells
        .map((val, cIdx) => {
          const ref = `${colIndexToLetter(cIdx)}${rNum}`;
          return `<c r="${ref}" t="inlineStr"><is><t>${escapeXml(val)}</t></is></c>`;
        })
        .join('');
      return `<row r="${rNum}">${cellXml}</row>`;
    })
    .join('');

  const contentTypes =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
    '</Types>';

  const rootRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>';

  const workbook =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<sheets><sheet name="${safeSheet}" sheetId="1" r:id="rId1"/></sheets>` +
    '</workbook>';

  const workbookRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
    '</Relationships>';

  const sheet1 =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<sheetData>${rowXml}</sheetData>` +
    '</worksheet>';

  return createZip([
    { name: '[Content_Types].xml', content: contentTypes },
    { name: '_rels/.rels', content: rootRels },
    { name: 'xl/workbook.xml', content: workbook },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRels },
    { name: 'xl/worksheets/sheet1.xml', content: sheet1 },
  ]);
}

function parseSharedStrings(xml: string): string[] {
  const strings: string[] = [];
  const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
  const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
  let siMatch: RegExpExecArray | null;
  while ((siMatch = siRegex.exec(xml)) !== null) {
    const inner = siMatch[1];
    let combined = '';
    let tMatch: RegExpExecArray | null;
    tRegex.lastIndex = 0;
    while ((tMatch = tRegex.exec(inner)) !== null) {
      combined += unescapeXml(tMatch[1]);
    }
    strings.push(combined);
  }
  return strings;
}

function readSheetRows(buffer: Buffer): Array<Record<string, string>> {
  const entries = readZipEntries(buffer);

  const sharedBuf = entries.get('xl/sharedStrings.xml');
  const sharedStrings = sharedBuf ? parseSharedStrings(sharedBuf.toString('utf8')) : [];

  let sheetBuf = entries.get('xl/worksheets/sheet1.xml');
  if (!sheetBuf) {
    for (const [name, buf] of entries.entries()) {
      if (name.startsWith('xl/worksheets/') && name.endsWith('.xml')) {
        sheetBuf = buf;
        break;
      }
    }
  }
  if (!sheetBuf) {
    throw new Error('The workbook does not contain any readable worksheet.');
  }

  const sheetXml = sheetBuf.toString('utf8');
  const matrix: string[][] = [];

  const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
  const cellRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
    const rowContent = rowMatch[1];
    const rowCells: string[] = [];
    let autoCol = 0;
    let cellMatch: RegExpExecArray | null;
    cellRegex.lastIndex = 0;

    while ((cellMatch = cellRegex.exec(rowContent)) !== null) {
      const attrs = cellMatch[1] || '';
      const inner = cellMatch[2] || '';

      const refMatch = /\br="([A-Z]+)\d+"/i.exec(attrs);
      const colIdx = refMatch ? colLetterToIndex(refMatch[1].toUpperCase()) : autoCol;
      autoCol = colIdx + 1;

      const typeMatch = /\bt="([^"]+)"/.exec(attrs);
      const cellType = typeMatch ? typeMatch[1] : '';

      let value = '';
      if (cellType === 'inlineStr') {
        const tMatches = inner.match(/<t\b[^>]*>([\s\S]*?)<\/t>/g) || [];
        value = tMatches
          .map((seg) => unescapeXml(seg.replace(/^<t\b[^>]*>|<\/t>$/g, '')))
          .join('');
      } else {
        const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner);
        const rawVal = vMatch ? unescapeXml(vMatch[1]) : '';
        if (cellType === 's') {
          const idx = Number.parseInt(rawVal, 10);
          value = Number.isFinite(idx) && sharedStrings[idx] !== undefined ? sharedStrings[idx] : '';
        } else {
          value = rawVal;
        }
      }

      rowCells[colIdx] = value.trim();
    }

    if (rowCells.some((c) => Boolean(c))) {
      matrix.push(rowCells);
    }
  }

  if (matrix.length < 2) return [];
  const headers = matrix[0];
  const rows: Array<Record<string, string>> = [];

  for (let r = 1; r < matrix.length; r += 1) {
    const cells = matrix[r];
    const obj: Record<string, string> = {};
    let hasValue = false;
    for (let c = 0; c < headers.length; c += 1) {
      const header = (headers[c] || '').trim();
      const val = (cells[c] || '').trim();
      if (header && val) {
        obj[header] = val;
        hasValue = true;
      }
    }
    if (hasValue) rows.push(obj);
  }
  return rows;
}

export async function buildInvitationTemplate(): Promise<Buffer> {
  return buildXlsxBuffer('Vendor Invitations', [
    INVITE_COLUMNS,
    ['Acme Industrial Supplies Pvt Ltd', 'Rahul Sharma', 'rahul@acme.example'],
  ]);
}

export async function buildRegistrationTemplate(): Promise<Buffer> {
  return buildXlsxBuffer('Vendor Registration', [
    REGISTRATION_COLUMNS,
    [
      'Acme Industrial Supplies Pvt Ltd',
      'Rahul Sharma',
      'India',
      '29ABCDE1234F1Z5',
      'ABCDE1234F',
      'HDFC Bank',
      'Acme Industrial Supplies Pvt Ltd',
      '50100123456789',
      'HDFC0001234',
      '10 Demo Industrial Road, Bengaluru, Karnataka, 560001',
    ],
  ]);
}

export async function parseInvitationWorkbook(buffer: Buffer): Promise<Array<{
  company: string;
  contact: string;
  email: string;
}>> {
  const rows = readSheetRows(buffer);
  if (rows.length === 0) {
    throw new Error('No vendor rows were found in the workbook.');
  }

  const results: Array<{ company: string; contact: string; email: string }> = [];
  rows.forEach((row, idx) => {
    const company = String(row['Vendor Company Name'] ?? row['Company'] ?? '').trim();
    const contact = String(row['Vendor Contact Name'] ?? row['Contact'] ?? '').trim();
    const email = String(row['Vendor Email'] ?? row['Email'] ?? '').trim().toLowerCase();
    if (!company && !contact && !email) return;
    if (!company || !contact || !isValidEmail(email)) {
      throw new Error(
        `Row ${idx + 2} is missing a company name, contact name, or valid email address.`,
      );
    }
    results.push({ company, contact, email });
  });

  if (results.length === 0) {
    throw new Error('No valid vendor invitation rows were found.');
  }
  return results;
}

export async function parseRegistrationPrefill(buffer: Buffer): Promise<Partial<VendorFormInput>> {
  const rows = readSheetRows(buffer);
  if (rows.length === 0) {
    throw new Error('No vendor details row found in the workbook.');
  }
  const r = rows[0];
  const str = (keys: string[]) => {
    for (const k of keys) {
      if (r[k] !== undefined && r[k].trim() !== '') {
        return r[k].trim();
      }
    }
    return undefined;
  };

  return {
    companyName: str(['Registered Company Name', 'Company Name', 'Company']),
    contactName: str(['Contact Person', 'Contact Name', 'Contact']),
    country: str(['Country']),
    taxId: str(['Tax Registration ID (GSTIN)', 'Tax Registration ID', 'GSTIN', 'Tax ID']),
    pan: str(['PAN (India)', 'PAN']),
    bankName: str(['Bank Name', 'Bank']),
    accountName: str(['Account Holder Name', 'Account Holder']),
    accountNumber: str(['Account Number']),
    ifsc: str(['IFSC', 'IFSC Code']),
    address: str(['Registered Address', 'Address']),
  };
}
