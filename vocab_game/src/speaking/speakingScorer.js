/**
 * ============================================================================
 * BỘ CHẤM ĐIỂM LUYỆN TẬP TỰ ĐỘNG THEO NHÓM Ý (SEMANTIC CONCEPTS)
 * ============================================================================
 */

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
      reason: 'Chưa có nội dung câu trả lời. Bạn hãy nói lại hoặc nhập bằng bàn phím.'
    };
  }
  if (cleaned.length < 2) {
    return {
      needsReview: true,
      reason: 'Bản chép lời quá ngắn. Hãy kiểm tra và chỉnh sửa trước khi chấm.'
    };
  }
  if (typeof speechConfidence === 'number' && speechConfidence > 0 && speechConfidence < 0.62) {
    return {
      needsReview: true,
      reason: `Độ rõ nhận dạng giọng nói thấp (${Math.round(speechConfidence * 100)}%). Hãy kiểm tra lại chữ trước khi chấm.`
    };
  }
  return { needsReview: false, reason: '' };
}

function checkForbiddenPatterns(normalized, forbiddenPatterns = []) {
  for (const rule of forbiddenPatterns) {
    if (rule.pattern === 'self_san_suffix') {
      const hasSelfSan =
        /(?:わたし|ぼく|おれ).{1,12}さん(?:です|だ)?$/.test(normalized) ||
        (normalized.endsWith('さんです') && normalized.length <= 10);
      if (hasSelfSan) {
        return rule.message || 'Lỗi dùng 「～さん」 cho tên của chính mình.';
      }
    }
  }
  return '';
}

function evaluateSingleConcept(concept, normalized, expandedForms) {
  const phrases = Array.isArray(concept.acceptedPhrases) ? concept.acceptedPhrases : [];

  if (concept.allowAnyProperNounWithDesu) {
    const hasDesu = normalized.includes('です') || normalized.includes('ともうします');
    if (normalized.length >= 3 && hasDesu) {
      return { matched: true, matchedPhrase: normalized };
    }
  }

  for (const phrase of phrases) {
    const normPhrase = normalizeJapaneseText(phrase);
    if (!normPhrase) continue;
    if (normalized.includes(normPhrase) || expandedForms.some((f) => f.includes(normPhrase))) {
      return { matched: true, matchedPhrase: phrase };
    }
  }

  return { matched: false, matchedPhrase: '' };
}

export function evaluateSpeakingAnswer(questionObj, rawTranscript, maxScore = 15) {
  const raw = String(rawTranscript || '').trim();
  const normalized = normalizeJapaneseText(raw);
  const evalSpec = questionObj?.semanticEvaluation || {};

  if (!normalized) {
    return {
      score: 0,
      maxScore,
      levelLabel: 'Chưa có câu trả lời',
      matchedConcepts: [],
      missingConcepts: (evalSpec.requiredConcepts || []).map((c) => c.label),
      reason: 'Bạn chưa nhập hoặc nói câu trả lời nào.',
      isPass: false
    };
  }

  const forbiddenError = checkForbiddenPatterns(normalized, evalSpec.forbiddenPatterns);
  if (forbiddenError) {
    const penaltyScore = Math.round(maxScore * 0.35 * 10) / 10;
    return {
      score: penaltyScore,
      maxScore,
      levelLabel: 'Sai quy tắc diễn đạt',
      matchedConcepts: [],
      missingConcepts: [],
      reason: forbiddenError,
      isPass: false
    };
  }

  const expandedForms = buildExpandedForms(normalized);
  const concepts = Array.isArray(evalSpec.requiredConcepts) ? evalSpec.requiredConcepts : [];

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

  const totalConcepts = Math.max(1, concepts.length);
  const conceptRatio = matchedConcepts.length / totalConcepts;

  if (matchedConcepts.length === 0) {
    return {
      score: Math.round(maxScore * 0.12 * 10) / 10,
      maxScore,
      levelLabel: 'Chưa đúng ý câu hỏi',
      matchedConcepts,
      missingConcepts,
      reason: `Chưa nêu được ý trọng tâm (${missingConcepts.join('; ')}). Câu mẫu ngắn: 「${evalSpec.shortSample || ''}」.`,
      isPass: false
    };
  }

  if (conceptRatio < 1) {
    const partialScore = Math.round(maxScore * (0.45 + 0.25 * conceptRatio) * 10) / 10;
    return {
      score: partialScore,
      maxScore,
      levelLabel: 'Đúng một phần ý (Thiếu thông tin)',
      matchedConcepts,
      missingConcepts,
      reason: `Đã đạt: ${matchedConcepts.join('; ')}. Còn thiếu: ${missingConcepts.join('; ')}.`,
      isPass: false
    };
  }

  let ratio = 0.72;

  const hasPoliteEnding =
    normalized.includes('です') ||
    normalized.includes('ます') ||
    normalized.includes('ません') ||
    normalized.includes('じゃありません') ||
    normalized.includes('ではありません') ||
    normalized.includes('あります');

  const hasParticleStructure =
    normalized.includes('は') ||
    normalized.includes('が') ||
    normalized.includes('に') ||
    normalized.includes('から') ||
    normalized.includes('まで') ||
    normalized.includes('と') ||
    normalized.includes('の');

  const normShortLen = normalizeJapaneseText(evalSpec.shortSample || '').length;
  const isFullSentence = normalized.length >= Math.max(6, normShortLen + 3);

  if (hasPoliteEnding) ratio += 0.13;
  if (hasParticleStructure && isFullSentence) ratio += 0.15;

  const finalScore = Math.min(maxScore, Math.round(maxScore * ratio * 10) / 10);

  let levelLabel = 'Đúng ý (Câu ngắn đạt)';
  let reason = `Đạt đủ ý bắt buộc (${matchedConcepts.join('; ')}). `;

  if (ratio >= 0.95) {
    levelLabel = 'Xuất sắc (Đúng ý & Đầy đủ mẫu câu)';
    reason += 'Câu trả lời đầy đủ chủ ngữ/trợ từ và đuôi câu lịch sự.';
  } else if (ratio >= 0.84) {
    levelLabel = 'Tốt (Đúng ý & Lịch sự)';
    reason += 'Có đuôi câu lịch sự. Mở rộng thêm chủ ngữ như câu mẫu để đạt điểm tối đa.';
  } else {
    reason += `Câu trả lời ngắn đã đạt yêu cầu. Thử diễn đạt đầy đủ hơn: 「${evalSpec.fullSample || ''}」.`;
  }

  return {
    score: finalScore,
    maxScore,
    levelLabel,
    matchedConcepts,
    missingConcepts: [],
    reason,
    isPass: true
  };
}
