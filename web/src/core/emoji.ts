/**
 * 表情符號（😀、國旗、膚色、組合）沒有字型能寫成 PDF 文字：加文字、改字時先拿掉，其他字照常寫，並說明略過了哪些。
 * 只處理 U+1F000 以上的表情符號與它們的組合字元；☀ ✂ © ™ 這類一般字型可能有的符號不在這裡（字型真的沒有時照缺字處理）。
 */
const RUN = /(?:[\u{1F000}-\u{1FAFF}\u{1F1E6}-\u{1F1FF}\u{E0020}-\u{E007F}]|[\u200d\ufe0e\ufe0f\u20e3](?=[\u{1F000}-\u{1FAFF}])|(?<=[\u{1F000}-\u{1FAFF}])[\u200d\ufe0e\ufe0f\u20e3])+/gu;

/** 拿掉表情符號；拿掉後前後都是空白時只留一個（「job 😀 team」→「job team」）。skipped 是拿掉的表情符號（不含組合字元） */
export function stripEmoji(text: string): { text: string; skipped: string } {
  const found: string[] = [];
  const out = text.replace(new RegExp(` ?${RUN.source}(?= )`, "gu"), m => { found.push(m.trim()); return ""; })
    .replace(RUN, m => { found.push(m); return ""; });
  const skipped = [...new Set(found.flatMap(m => [...m].filter(ch => (ch.codePointAt(0) ?? 0) >= 0x1f000 && !/[\u{1F3FB}-\u{1F3FF}\u{E0020}-\u{E007F}]/u.test(ch))))].join("");
  return { text: out, skipped };
}
