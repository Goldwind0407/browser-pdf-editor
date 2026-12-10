/** 表單填入的文字需要另外的字型嗎（WinAnsi 以外的字，例如中日韓）；介面與 Worker 共用，不載入 mupdf */
export const needsFormFont = (s: string) => /[^\x00-\xff\u2013\u2014\u2018\u2019\u201a\u201c\u201d\u201e\u2020-\u2022\u2026\u2030\u2039\u203a\u20ac\u2122\u0152\u0153\u0160\u0161\u0178\u017d\u017e\u0192\u02c6\u02dc]/.test(s);
