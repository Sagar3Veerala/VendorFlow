import ExcelJS from 'exceljs';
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

function cellToString(value: ExcelJS.CellValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') {
    if ('text' in value && typeof value.text === 'string') return value.text.trim();
    if ('result' in value && value.result !== undefined && value.result !== null) {
      return String(value.result).trim();
    }
    if ('richText' in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text).join('').trim();
    }
    return '';
  }
  return String(value).trim();
}

export async function buildInvitationTemplate(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Vendor Invitations');
  ws.addRow(INVITE_COLUMNS);
  ws.addRow(['Acme Industrial Supplies Pvt Ltd', 'Rahul Sharma', 'rahul@acme.example']);
  ws.getRow(1).font = { bold: true };
  ws.columns = [{ width: 34 }, { width: 24 }, { width: 30 }];
  const arrayBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuf);
}

export async function buildRegistrationTemplate(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Vendor Registration');
  ws.addRow(REGISTRATION_COLUMNS);
  ws.addRow([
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
  ]);
  ws.getRow(1).font = { bold: true };
  ws.columns = REGISTRATION_COLUMNS.map(() => ({ width: 26 }));
  const arrayBuf = await wb.xlsx.writeBuffer();
  return Buffer.from(arrayBuf);
}

async function readSheetRows(buffer: Buffer): Promise<Array<Record<string, string>>> {
  const wb = new ExcelJS.Workbook();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  await wb.xlsx.load(buffer as any);
  const ws = wb.worksheets[0];
  if (!ws) {
    throw new Error('The workbook does not contain any sheets.');
  }

  const headers: string[] = [];
  ws.getRow(1).eachCell({ includeEmpty: true }, (cell, colNumber) => {
    headers[colNumber] = cellToString(cell.value);
  });

  const rows: Array<Record<string, string>> = [];
  for (let r = 2; r <= ws.rowCount; r += 1) {
    const row = ws.getRow(r);
    const obj: Record<string, string> = {};
    let hasValue = false;
    row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
      const header = headers[colNumber];
      if (!header) return;
      const str = cellToString(cell.value);
      if (str) {
        obj[header] = str;
        hasValue = true;
      }
    });
    if (hasValue) rows.push(obj);
  }
  return rows;
}

export async function parseInvitationWorkbook(buffer: Buffer): Promise<Array<{
  company: string;
  contact: string;
  email: string;
}>> {
  const rows = await readSheetRows(buffer);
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
  const rows = await readSheetRows(buffer);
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
