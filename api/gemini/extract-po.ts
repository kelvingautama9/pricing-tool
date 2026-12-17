import { GoogleGenAI } from '@google/genai';

export const config = {
  runtime: 'nodejs',
  maxDuration: 60,
};

export const maxDuration = 60;

const EXTRACTION_TIMEOUT_MS = 18_000;

function resolveServerApiKey(): string {
  const raw =
    process.env.GEMINI_API_KEY ||
    process.env.VITE_GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.API_KEY ||
    process.env.NEXT_PUBLIC_GEMINI_API_KEY ||
    '';
  return raw.replace(/^["']|["']$/g, '').trim();
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`PO_EXTRACT_TIMEOUT: Tidak merespons dalam ${Math.round(ms / 1000)} detik.`)),
      ms
    );
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

const PO_EXTRACTION_SCHEMA = {
  type: 'object',
  properties: {
    isPoDocument: {
      type: 'boolean',
      description: 'True jika dokumen/gambar berisi PO, RFQ, penawaran, atau daftar spesifikasi karton/sheet/box.',
    },
    poNumber: {
      type: 'string',
      description: 'Nomor PO / Purchase Order jika tertulis (kosongkan jika tidak ada).',
    },
    poDate: {
      type: 'string',
      description: 'Tanggal PO jika tertulis.',
    },
    customerName: {
      type: 'string',
      description: 'Nama perusahaan pembeli / customer (PT / CV / nama klien) yang menerbitkan PO.',
    },
    notes: {
      type: 'string',
      description: 'Catatan singkat pengiriman/PPN/syarat jika tertulis di PO.',
    },
    items: {
      type: 'array',
      description: 'Daftar semua item sheet / karton / box yang tertera di PO.',
      items: {
        type: 'object',
        properties: {
          itemName: { type: 'string', description: 'Nama produk / kode item pada baris PO.' },
          rawSpecText: { type: 'string', description: 'Teks spesifikasi bahan persis seperti tertulis di PO (misal K150/M125/K125 C/F).' },
          flute: {
            type: 'string',
            description: 'Tipe flute terdeteksi: B/F, C/F, E/F, atau CB/F (BC/DW = CB/F). Kosongkan jika tidak tertulis.',
          },
          topLayer: { type: 'string', description: 'Kode layer paling atas (mis. K125, K150, K200, K275, M100, M110, M125, M135, M150).' },
          flute1Layer: { type: 'string', description: 'Hanya untuk Double Wall (CB/F): kode layer flute 1.' },
          midLayer: { type: 'string', description: 'Kode layer tengah / medium.' },
          flute2Layer: { type: 'string', description: 'Hanya untuk Double Wall (CB/F): kode layer flute 2.' },
          botLayer: { type: 'string', description: 'Kode layer paling bawah.' },
          sheetLengthMm: { type: 'number', description: 'Panjang sheet dalam milimeter (mm). Konversi ke mm jika tertulis dalam cm (x10).' },
          sheetWidthMm: { type: 'number', description: 'Lebar sheet dalam milimeter (mm). Konversi ke mm jika tertulis dalam cm (x10).' },
          quantityPcs: { type: 'number', description: 'Jumlah order (qty) dalam pcs/lembar (angka murni tanpa pemisah ribuan).' },
          poUnitPriceRp: { type: 'number', description: 'Harga satuan per pcs / lembar dari PO dalam Rupiah (angka murni, tanpa PPN jika dipisah). 0 jika tidak tertulis.' },
        },
        required: ['rawSpecText'],
      },
    },
  },
  required: ['isPoDocument', 'items'],
};

const PO_EXTRACTION_PROMPT = `Anda adalah mesin ekstraksi dokumen Purchase Order (PO) & RFQ pabrik karton corrugated sheet (MYPAK).
TUGAS: Ekstrak data PO dari gambar/PDF/teks terlampir ke JSON terstruktur secara SANGAT TELITI.

ATURAN KETAT (0% HALUSINASI):
1. Baca persis angka & teks yang terlihat di dokumen. JANGAN menghitung harga sendiri atau mengarang angka yang tidak tertulis.
2. Untuk nama customer (customerName), ambil nama perusahaan PEMBELI (penerbit PO / header perusahaan pemesan), BUKAN nama supplier "MYPAK" / "PT Mypak".
3. Konversi notasi substance umum:
   - Single Wall (3 layer): mis. "K150/M125/K125", "150/125/125" -> topLayer/midLayer/botLayer (jika tanpa huruf K/M, asumsikan outer K jika >=125 atau ikuti keterangan Kraft/Medium di PO).
   - Double Wall (5 layer): mis. "K150/M125/M125/M125/K125", "K150/M125x3/K125", "BC", "CB", "DW" -> flute="CB/F", isi 5 layer (topLayer, flute1Layer, midLayer, flute2Layer, botLayer).
   - Flute: "B", "BF", "B-Flute" -> "B/F" | "C", "CF", "C-Flute" -> "C/F" | "E", "EF", "E-Flute" -> "E/F" | "BC", "CB", "B/C", "C/B", "DW", "Double Wall" -> "CB/F".
4. Dimensi sheet: jika tertulis "1860 x 1161 mm" -> sheetLengthMm=1860, sheetWidthMm=1161. Jika tertulis dalam cm (mis. 186 x 116.1 cm), konversi ke mm (x10).
5. Harga satuan (poUnitPriceRp): ambil harga per pcs/sheet (bukan subtotal total). Hilangkan titik ribuan (Rp 10.058,76 -> 10058.76). Jika tidak ada harga, isi 0.
6. Jika dokumen bukan PO / tidak berisi spesifikasi karton, set isPoDocument=false dan items=[].`;

export default async function handler(req: any, res: any) {
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Method Not Allowed' });
    return;
  }

  const body =
    typeof req.body === 'string'
      ? (() => {
          try {
            return JSON.parse(req.body);
          } catch {
            return {};
          }
        })()
      : req.body || {};

  const images = Array.isArray(body.images) ? body.images : [];
  const pdfBase64 = typeof body.pdfBase64 === 'string' ? body.pdfBase64 : '';
  const documentText = typeof body.documentText === 'string' ? body.documentText : '';
  const userNote = typeof body.userNote === 'string' ? body.userNote : '';

  if (images.length === 0 && !pdfBase64 && !documentText.trim()) {
    res.status(400).json({ success: false, message: 'Tidak ada gambar, PDF, atau teks PO untuk dianalisis.' });
    return;
  }

  const apiKey = resolveServerApiKey();
  if (!apiKey) {
    res.status(200).json({
      success: false,
      isMissingKey: true,
      message: 'GEMINI_API_KEY belum tersedia di server.',
    });
    return;
  }

  try {
    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });

    const inputBlocks: Array<Record<string, unknown>> = [];

    for (const img of images.slice(0, 3)) {
      if (img?.data && img?.mimeType) {
        inputBlocks.push({
          type: 'image',
          mime_type: String(img.mimeType),
          data: String(img.data),
        });
      }
    }

    if (pdfBase64) {
      inputBlocks.push({
        type: 'document',
        mime_type: 'application/pdf',
        data: pdfBase64,
      });
    }

    let promptText = PO_EXTRACTION_PROMPT;
    if (documentText.trim()) {
      promptText += `\n\n[TEKS DOKUMEN TERLAMPIR]\n${documentText.slice(0, 14000)}`;
    }
    if (userNote.trim()) {
      promptText += `\n\n[CATATAN USER]\n${userNote.slice(0, 500)}`;
    }
    inputBlocks.push({ type: 'text', text: promptText });

    const candidateModels = ['gemini-3.5-flash-lite', 'gemini-2.5-flash'];
    let lastError = 'Gagal mengekstrak dokumen PO.';

    for (const modelName of candidateModels) {
      try {
        const genConfig: Record<string, unknown> = {
          max_output_tokens: 2048,
        };
        if (modelName.includes('3.5-flash-lite')) {
          genConfig.thinking_level = 'minimal';
        } else {
          genConfig.temperature = 0.0;
        }

        const interaction = await withTimeout(
          ai.interactions.create({
            model: modelName,
            input: inputBlocks as any,
            store: false,
            generation_config: genConfig as any,
            response_format: {
              type: 'text',
              mime_type: 'application/json',
              schema: PO_EXTRACTION_SCHEMA,
            } as any,
          }),
          EXTRACTION_TIMEOUT_MS
        );

        const rawJson = interaction.output_text?.trim() || '';
        if (rawJson) {
          const parsed = JSON.parse(rawJson);
          res.status(200).json({
            success: true,
            modelUsed: modelName,
            data: parsed,
          });
          return;
        }
      } catch (err: unknown) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }

    res.status(200).json({
      success: false,
      message: lastError,
    });
  } catch (err: unknown) {
    res.status(200).json({
      success: false,
      message: err instanceof Error ? err.message : String(err),
    });
  }
}
