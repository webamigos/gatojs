import { crc32, deflateRawSync } from "node:zlib";

interface Entry {
  name: string;
  content: Uint8Array;
}

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const text = (value: string) => new TextEncoder().encode(value);

function localHeader(name: Uint8Array, entry: Entry, packed: Uint8Array) {
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(20, 4);
  header.writeUInt16LE(8, 8);
  header.writeUInt32LE(crc32(entry.content), 14);
  header.writeUInt32LE(packed.byteLength, 18);
  header.writeUInt32LE(entry.content.byteLength, 22);
  header.writeUInt16LE(name.byteLength, 26);
  return header;
}

function directoryEntry(local: Buffer, offset: number) {
  const header = Buffer.alloc(46);
  header.writeUInt32LE(0x02014b50, 0);
  header.writeUInt16LE(20, 4);
  local.copy(header, 6, 4, 30);
  header.writeUInt32LE(offset, 42);
  return header;
}

function zip(entries: Entry[]): Uint8Array {
  const files: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = text(entry.name);
    const packed = deflateRawSync(entry.content);
    const local = localHeader(name, entry, packed);
    files.push(local, name, packed);
    directory.push(directoryEntry(local, offset), name);
    offset += local.byteLength + name.byteLength + packed.byteLength;
  }
  const directorySize = Buffer.concat(directory).byteLength;
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directorySize, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...files, ...directory, end]));
}

export function noise(length: number): Uint8Array {
  const content = new Uint8Array(length);
  let state = 0x2f6e2b1;
  for (let index = 0; index < length; index += 1) {
    state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
    content[index] = state >>> 24;
  }
  return content;
}

function officeEntries(
  main: string,
  mainType: string,
  root: string,
  media: string,
): Entry[] {
  return [
    {
      name: "[Content_Types].xml",
      content: text(
        `${XML_HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/${main}" ContentType="${mainType}"/></Types>`,
      ),
    },
    {
      name: "_rels/.rels",
      content: text(
        `${XML_HEAD}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="${main}"/></Relationships>`,
      ),
    },
    { name: main, content: text(`${XML_HEAD}${root}`) },
    { name: media, content: noise(3_145_728) },
  ];
}

const wordEntries = () =>
  officeEntries(
    "word/document.xml",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml",
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p/></w:body></w:document>',
    "word/media/image1.png",
  );

export const wordFile = () => zip(wordEntries());

export function wordFileWithTheTypesAtTheEnd(): Uint8Array {
  const [types, ...others] = wordEntries();
  return zip([...others, types!]);
}

export const excelFile = () =>
  zip(
    officeEntries(
      "xl/workbook.xml",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml",
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets/></workbook>',
      "xl/media/image1.png",
    ),
  );
