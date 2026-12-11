// Writes test/fixtures/test-boq.xlsx: a small client BOQ used by the end-to-end checks.
const ExcelJS = require("exceljs"), path = require("path");
(async () => {
  const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet("BOQ");
  ws.addRow(["TEST TOWER – Lighting BOQ"]); ws.addRow(["Client: Test Customer LLC"]); ws.addRow([]);
  ws.addRow(["S.No", "Description", "Area", "Qty", "Unit"]);
  [[1, "L1 Recessed LED downlight 12W IP44 4000K CRI>80", "Corridors", 40, "Nos"],
   [2, "L2 LED panel 600x600 recessed 36W 4000K UGR<19", "Offices", 25, "Nos"],
   [3, "L3 LED strip 9.6W/m 3000K IP20 in cove", "Lobby", 60, "m"],
   [4, "EM1 Recessed LED downlight 12W 4000K with 3 hour emergency pack", "Stairs", 8, "Nos"],
   [5, "Exit sign maintained 3 hour self-test", "Exits", 6, "Nos"]].forEach(r => ws.addRow(r));
  await wb.xlsx.writeFile(path.join(__dirname, "fixtures", "test-boq.xlsx"));
  console.log("written");
})();
