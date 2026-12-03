import {
  createCustomExportWorkbook,
  parseCustomExportRequest,
  previewCustomExport,
} from "../services/customExport.js";

export async function previewExport(req, res) {
  const parsed = parseCustomExportRequest(req.body);
  if (parsed.error) return res.status(400).json({ message: parsed.error });
  const preview = await previewCustomExport(req.user.id, parsed.config);
  res.json({ ...preview, maxRows: 10000 });
}

export async function downloadExport(req, res) {
  const parsed = parseCustomExportRequest(req.body);
  if (parsed.error) return res.status(400).json({ message: parsed.error });
  let workbook;
  try {
    workbook = await createCustomExportWorkbook(req.user.id, parsed.config);
  } catch (error) {
    if (error.status === 413 || error.status === 422)
      return res.status(error.status).json({ message: error.message });
    throw error;
  }
  const content = await workbook.xlsx.writeBuffer();
  const encodedName = encodeURIComponent(`${parsed.config.fileName}.xlsx`);
  res
    .set({
      "Cache-Control": "no-store",
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="custom-export.xlsx"; filename*=UTF-8''${encodedName}`,
    })
    .send(Buffer.from(content));
}
