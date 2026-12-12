// speakingScorer.js (v2) - chấm chặt hơn: biên số, thứ tự ý, đuôi か, phủ định, nói thừa
const EQUIVALENT_READING_GROUPS = [
  ['20さい', 'はたち', 'にじゅっさい', 'にじゅうさい', '20歳'],
  ['9がつ', 'くがつ', '9月'], ['4がつ', 'しがつ', '4月'], ['7がつ', 'しちがつ', '7月'], ['10がつ', 'じゅうがつ', '10月'],
  ['1にち', 'ついたち', '1日'], ['2か', 'ふつか', '2日'], ['5か', 'いつか', '5日'], ['20か', 'はつか', '20日'],
  ['7じはん', 'しちじはん', '7時半', '7:30'], ['8じはん', 'はちじはん', '8時半', '8:30'],
  ['6じ', 'ろくじ', '6時', '6:00'], ['5じ', 'ごじ', '5時', '5:00'],
  ['ちかいっかい', '地下1階', 'ちか1かい', 'ちかいちかい'],
  ['いっかい', '1階', '1かい'], ['さんがい', '3階', '3がい', 'さんかい'], ['よんかい', '4階', '4かい'],
  ['83000', '83,000', 'はちまんさんぜん', '8万3千'], ['7300', '7,300', 'ななせんさんびゃく', '7千3百']
];
// Chữ Hán hay gặp khi trình duyệt nhận diện -> kana (để so với đáp án viết kana)
const KANJI_TO_KANA = [
  ['会社員', 'かいしゃいん'], ['社員', 'しゃいん'], ['学生', 'がくせい'], ['先生', 'せんせい'], ['本田', 'ほんだ'],
  ['日本人', 'にほんじん'], ['日本', 'にほん'], ['中国', 'ちゅうごく'], ['旅行', 'りょこう'], ['水泳', 'すいえい'],
  ['金曜日', 'きんようび'], ['月曜日', 'げつようび'], ['土曜日', 'どようび'], ['日曜日', 'にちようび'], ['時', 'じ'], ['分', 'ふん'], ['歳', 'さい'], ['円', 'えん']
];
const PARTICLES = ['ごぜん', 'ごご', 'です', 'でした', 'ます', 'の', 'と', 'に', 'を', 'は', 'も', 'から', 'まで', 'さん', 'えっと', 'あの', 'ええと', 'えーと', 'でございます'];
const YES = ['はい', 'ええ'], NO = ['いいえ', 'いえ'];

const toHira = (s) => s.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));

export function normalizeJapaneseText(rawText) {
  let t = String(rawText || '').normalize('NFKC').trim().toLowerCase();
  t = t.replace(/[。、！？!?,.\s「」『』()]/g, '');
  return t;
}
// Chuẩn hoá để so khớp: NFKC, bỏ dấu câu, katakana->hiragana, bỏ ー, chữ Hán->kana
function fold(raw) {
  let t = normalizeJapaneseText(raw).replace(/,/g, '');
  KANJI_TO_KANA.forEach(([k, v]) => { t = t.split(k).join(v); });
  return toHira(t).replace(/ー/g, '');
}

export function assessTranscriptConfidence(transcript, speechConfidence = null) {
  const cleaned = String(transcript || '').trim();
  if (!cleaned) return { needsReview: true, reason: 'Chưa có nội dung câu trả lời. Bạn hãy nói lại.' };
  if (typeof speechConfidence === 'number' && speechConfidence > 0 && speechConfidence < 0.62)
    return { needsReview: true, reason: 'Độ rõ nhận dạng giọng nói thấp. Hãy thử nói rõ hơn.' };
  return { needsReview: false, reason: '' };
}

const isDigit = (c) => !!c && /[0-9]/.test(c);

// Tìm phrase trong text từ vị trí `from`, có kiểm tra biên. Trả về {start,end} hoặc null
function findPhrase(text, phrase, from, isPolarity) {
  let idx = text.indexOf(phrase, from);
  while (idx !== -1) {
    const end = idx + phrase.length;
    const prev = text[idx - 1], next = text[end];
    let ok = true;
    if (isDigit(phrase[0]) && isDigit(prev)) ok = false;            // 128さい != 28さい
    if (isDigit(phrase[phrase.length - 1]) && isDigit(next)) ok = false; // 7300 != 73000
    if (phrase.endsWith('じ') && (text.startsWith('はん', end) || isDigit(next))) ok = false; // 6じ != 6じはん
    if (isPolarity && idx > 4) ok = false;                          // はい/いいえ phải đứng đầu câu
    if (ok) return { start: idx, end };
    idx = text.indexOf(phrase, idx + 1);
  }
  return null;
}

function variantsOf(phrase) {
  const p = fold(phrase);
  const out = new Set([p]);
  EQUIVALENT_READING_GROUPS.forEach((g) => {
    const ng = g.map(fold);
    if (ng.includes(p)) ng.forEach((x) => out.add(x));
  });
  return Array.from(out).filter(Boolean);
}

export function evaluateSpeakingAnswer(questionObj, rawTranscript) {
  const text = fold(rawTranscript);
  const concepts = questionObj?.semanticEvaluation?.requiredConcepts || [];
  const fail = (extra = {}) => ({ matchedConcepts: [], missingConcepts: concepts.map((c) => c.label), isPass: false, reasons: [], heard: String(rawTranscript || ''), ...extra });
  if (!text || !concepts.length) return fail({ reasons: ['empty'] });

  const sample = fold(questionObj?.sample || '');
  const reasons = [];
  const matched = [], missing = [];
  const spans = [];
  let cursor = 0;

  // Thứ tự kiểm tra theo thứ tự xuất hiện trong câu MẪU (vd "ホンダの しゃいん" => Ý2 trước Ý1)
  const sampleIdx = (c) => {
    const ps = (c.acceptedPhrases || []).flatMap(variantsOf).map((v) => sample.indexOf(v)).filter((i) => i >= 0);
    return ps.length ? Math.min(...ps) : Infinity;
  };
  const ordered = concepts.map((c, i) => ({ c, i, k: sampleIdx(c) })).sort((a, b) => (a.k - b.k) || (a.i - b.i)).map((x) => x.c);

  ordered.forEach((c) => {
    let best = null;
    for (const ph of (c.acceptedPhrases || [])) {
      const polarity = YES.includes(fold(ph)) || NO.includes(fold(ph));
      for (const v of variantsOf(ph)) {
        const m = findPhrase(text, v, cursor, polarity);   // phải nằm SAU ý trước => đúng thứ tự
        if (m && (!best || m.start < best.start)) best = m;
      }
    }
    if (best) { matched.push(c.label); spans.push(best); cursor = best.end; }
    else missing.push(c.label);
  });

  // Mâu thuẫn Có/Không
  const hasYes = /^(えっと|あの|ええと|えーと)?(はい|ええ)/.test(text);
  const hasNo = /^(えっと|あの|ええと|えーと)?(いいえ|いえ)/.test(text);
  if (hasYes && /いいえ/.test(text)) reasons.push('mâu thuẫn はい/いいえ');

  // Đuôi か = đang HỎI lại, không phải trả lời
  const lastEnd = spans.length ? Math.max(...spans.map((s) => s.end)) : 0;
  if (/(です|ます|でした)か$/.test(text) || (text.endsWith('か') && lastEnd !== text.length)) reasons.push('kết thúc bằng か (câu hỏi), đáp án phải là です/ます');

  // Phủ định không có trong mẫu
  if (/(じゃありません|ではありません|じゃない|ではない|ません)$/.test(text) && !/ません|じゃありません|ではありません/.test(sample)) reasons.push('dùng dạng phủ định');

  // Nói thừa: bỏ phần đã khớp + từ cho phép, còn >2 ký tự là lạc đề
  let residue = text;
  spans.sort((a, b) => b.start - a.start).forEach((s) => { residue = residue.slice(0, s.start) + residue.slice(s.end); });
  const body = fold(questionObj?.sample || '').replace(/^(はい|ええ|いいえ|いえ)/, '');
  const coarse = body.split(/です|ます|でした|から|まで|さん/).filter(Boolean);
  const sampleTokens = [...coarse, ...coarse.flatMap((t) => t.split(/[のとにをはもが]/)).filter(Boolean)];
  [...sampleTokens, ...YES, ...NO, ...PARTICLES].sort((a, b) => b.length - a.length).forEach((tok) => { residue = residue.split(tok).join(''); });
  residue = residue.replace(/[0-9a-z]/g, '');
  if (residue.length > 1) reasons.push(`nói thừa/không rõ: "${residue}"`);

  const isPass = missing.length === 0 && reasons.length === 0;
  return { matchedConcepts: matched, missingConcepts: missing, isPass, reasons, heard: String(rawTranscript || '') };
}