# Picture Converter · Excel Image Exporter

A local Node.js tool that turns embedded images in an Excel workbook into named JPEGs. Use it when a spreadsheet serves as an image catalog and each row needs its own file. The workbook is processed on your own computer, not uploaded to a cloud service.

## Quick start

Use Node.js 24 and npm. From the project folder:

```sh
npm ci
npm start
```

Open [the local app](http://127.0.0.1:51837/) if the browser does not open automatically. Upload an `.xlsx`, choose or enter a writable output folder, and start the export. Use a fresh output folder for a demo: the tool does not overwrite existing JPEGs.

Try [the synthetic workbook](demo/sample.xlsx). It yields `iDEMO-001.jpg`, `iDEMO-002.jpg` and a CSV export report. Nothing in the workbook represents real products.

## Input and output

- The first worksheet is read. Row 1 is the header; put the article ID in column A, optional material in B, and the embedded image in D. Column C does not control the output name.
- The tool recognizes Excel Rich Data image references and traditional drawing images anchored to the image column. It does not download linked images.
- JPEGs use the name `i<article-id>.jpg`. The CSV records each processed row's outcome and explains failures such as duplicate IDs, missing images or existing JPEGs.
- Windows supports a native folder picker. For other platforms, enter the path manually. This project is intended for local use, not as a hosted service.

## Tests and Windows packaging

Run `npm test` for the synthetic tests. Additional checks requiring a separately supplied workbook are skipped when the fixture is absent. See [fixture notes](tests/fixtures/README.md).

On Windows, run `npm run build:win` to build `dist/ExcelImageExporter.exe`. The build embeds the UI inside the executable. No Windows binary is included here.

## Compatibility note

The current parser is tested with the supplied demo format; other workbook writers can use a different string or drawing layout. Validate a representative workbook before relying on batch results. No public license is included in this draft.
