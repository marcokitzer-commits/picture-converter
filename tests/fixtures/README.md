The public demo workbook is in `demo/sample.xlsx`. Optional workbook-specific
tests look for `_test bilder.xlsx` at the repository root and skip if it is
missing. Do not commit the optional workbook or substitute the demo for it:
these tests expect the original fixture's worksheet and Rich Data structure.
