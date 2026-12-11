const EQUIVALENT_READING_GROUPS = [
  ['20さい', 'はたち', 'にじゅっさい', 'にじゅうさい', '20歳'],
  ['9がつ', 'くがつ', '9月'],
  ['4がつ', 'しがつ', '4月'],
  ['7がつ', 'しちがつ', '7月'],
  ['10がつ', 'じゅうがつ', '10月'],
  ['1にち', 'ついたち', '1日'],
  ['2か', 'ふつか', '2日'],
  ['5か', 'いつか', '5日'],
  ['20か', 'はつか', '20日'],
  ['7じはん', 'しちじはん', '7時半', '7:30'],
  ['8じはん', 'はちじはん', '8時半', '8:30'],
  ['6じ', 'ろくじ', '6時', '6:00'],
  ['5じ', 'ごじ', '5時', '5:00'],
  ['ちかいっかい', '地下1階', 'ちか1かい', 'ちかいちかい'],
  ['いっかい', '1階', '1かい'],
  ['さんがい', '3階', '3がい', 'さんかい'],
  ['よんかい', '4階', '4かい'],
  ['83000', '83,000', 'はちまんさんぜん', '8万3千'],
  ['7300', '7,300', 'ななせんさんびゃく', '7千3百']
];

export function normalizeJapaneseText(rawText) {
  let text = String(rawText || '')
    .trim()
    .toLowerCase()
    .replace(/[。、！？!?,.\s 「」『』（）()]/g, '');

  text = text.replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0));
  return text;
}

function buildExpandedForms(normalizedText) {
  const forms = new Set([normalizedText]);
  EQUIVALENT_READING_GROUPS.forEach((group) => {
    const normGroup = group.map((item) => normalizeJapaneseText(item));
    if (normGroup.some((token) => token && normalizedText.includes(token))) {
      normGroup.forEach((token) => forms.add(token));
    }
  });
  return Array.from(forms);
}

export function assessTranscriptConfidence(transcript, speechConfidence = null) {
  const cleaned = String(transcript || '').trim();
  if (!cleaned) {
    return {
      needsReview: true,
      reason: 'Chưa có nội dung câu trả lời. Bạn hãy nói lại.'
    };
  }
  if (cleaned.length < 1) {
    return {
      needsReview: true,
      reason: 'Bản chép lời quá ngắn. Hãy thử nói lại.'
    };
  }
  if (typeof speechConfidence === 'number' && speechConfidence > 0 && speechConfidence < 0.62) {
    return {
      needsReview: true,
      reason: 'Độ rõ nhận dạng giọng nói thấp. Hãy thử nói rõ hơn.'
    };
  }
  return { needsReview: false, reason: '' };
}

function evaluateSingleConcept(concept, normalized, expandedForms) {
  const phrases = Array.isArray(concept.acceptedPhrases) ? concept.acceptedPhrases : [];

  for (const phrase of phrases) {
    const normPhrase = normalizeJapaneseText(phrase);
    if (!normPhrase) continue;
    if (normalized.includes(normPhrase) || expandedForms.some((f) => f.includes(normPhrase))) {
      return { matched: true, matchedPhrase: phrase };
    }
  }

  return { matched: false, matchedPhrase: '' };
}

export function evaluateSpeakingAnswer(questionObj, rawTranscript) {
  const raw = String(rawTranscript || '').trim();
  const normalized = normalizeJapaneseText(raw);
  const evalSpec = questionObj?.semanticEvaluation || {};
  const concepts = Array.isArray(evalSpec.requiredConcepts) ? evalSpec.requiredConcepts : [];

  if (!normalized || concepts.length === 0) {
    return {
      matchedConcepts: [],
      missingConcepts: concepts.map((c) => c.label),
      isPass: false
    };
  }

  const expandedForms = buildExpandedForms(normalized);
  const matchedConcepts = [];
  const missingConcepts = [];

  concepts.forEach((concept) => {
    const res = evaluateSingleConcept(concept, normalized, expandedForms);
    if (res.matched) {
      matchedConcepts.push(concept.label);
    } else {
      missingConcepts.push(concept.label);
    }
  });

  return {
    matchedConcepts,
    missingConcepts,
    isPass: matchedConcepts.length === concepts.length
  };
}
