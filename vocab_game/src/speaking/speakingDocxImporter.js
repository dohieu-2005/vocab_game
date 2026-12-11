import {
  deleteImageBlobFromIdb,
  loadUserCustomCourses,
  saveImageBlobToIdb,
  saveUserCustomCourses
} from './speakingStorage.js';

const WORD_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const DRAWING_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
const MAX_DOCX_BYTES = 25 * 1024 * 1024;

function cleanText(value) {
  return String(value || '').replace(/\u00a0/g, ' ').trim();
}

function fileStem(value) {
  return cleanText(value).split(/[\\/]/).pop().replace(/\.[^.]+$/, '').toLocaleLowerCase();
}

function normalizeRelTarget(target) {
  return cleanText(target).split('#')[0].replace(/^\.\//, '').replace(/^\/?(?:word\/)?/, '');
}

function parseLabel(line) {
  const text = cleanText(line);
  // Hỗ trợ cả dạng "Câu 1: ..." và "Câu: ..."
  const numberedQuestion = text.match(/^Câu\s+(\d+)\s*:\s*(.*)$/i);
  if (numberedQuestion) {
    return { label: 'câu', value: `${numberedQuestion[1]}: ${cleanText(numberedQuestion[2])}` };
  }

  const match = text.match(/^(Bài|Cấp|Tranh|Câu|Đọc|Nghĩa|Ý\s*\d+|Mẫu|Chế độ|Ghi chú)\s*:\s*(.*)$/i);
  return match ? { label: match[1].toLocaleLowerCase(), value: cleanText(match[2]) } : null;
}

function getParagraphText(paragraph) {
  return Array.from(paragraph.getElementsByTagNameNS(WORD_NS, 't'))
    .map((node) => node.textContent || '')
    .join('');
}

function toImageMime(path) {
  const ext = path.split('.').pop().toLowerCase();
  return ({ jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' })[ext] || 'application/octet-stream';
}

function normalizeAnswerConcepts(question) {
  return Object.entries(question.answers)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([number, alternatives]) => ({
      label: `Ý ${number}`,
      acceptedPhrases: alternatives
    }));
}

function parseDocumentParagraphs(documentXml, relationshipXml) {
  const doc = new DOMParser().parseFromString(documentXml, 'application/xml');
  const relDoc = new DOMParser().parseFromString(relationshipXml, 'application/xml');
  if (doc.querySelector('parsererror') || relDoc.querySelector('parsererror')) {
    throw new Error('DOCX chứa XML bị lỗi nên không thể đọc câu hỏi.');
  }

  const relationships = new Map();
  Array.from(relDoc.getElementsByTagNameNS(PACKAGE_REL_NS, 'Relationship')).forEach((rel) => {
    if ((rel.getAttribute('Type') || '').endsWith('/image')) {
      const normalizedTarget = normalizeRelTarget(rel.getAttribute('Target'));
      if (normalizedTarget) {
        relationships.set(rel.getAttribute('Id'), normalizedTarget);
      }
    }
  });

  const state = { lesson: '', level: '', imageRef: '', mode: 'trả lời' };
  const questions = [];
  const imageTargets = new Map();
  const ambiguousStems = new Set();
  let current = null;

  const finishQuestion = () => {
    if (!current) return;
    if (!current.question || !current.imageRef || !current.lesson || !current.level) {
      throw new Error(`Câu ${current.number || ''} thiếu câu hỏi, Bài, Cấp hoặc Tranh.`);
    }
    if (!Object.keys(current.answers).length) {
      throw new Error(`Câu ${current.number || ''} thiếu ít nhất một dòng Ý để nhận diện câu trả lời.`);
    }
    current.semanticEvaluation = {
      requiredConcepts: normalizeAnswerConcepts(current),
      shortSample: current.sample,
      fullSample: current.sample
    };
    current.lang = /[\u3040-\u30ff\u4e00-\u9faf]/.test(current.question) ? 'ja-JP' : 'en-US';
    questions.push(current);
    current = null;
  };

  const paragraphs = Array.from(doc.getElementsByTagNameNS(WORD_NS, 'p'));
  paragraphs.forEach((paragraph) => {
    const line = cleanText(getParagraphText(paragraph));
    const imageIds = Array.from(paragraph.getElementsByTagNameNS(DRAWING_NS, 'blip'))
      .map((node) => node.getAttributeNS(REL_NS, 'embed'))
      .filter(Boolean);

    if (line) {
      const field = parseLabel(line);
      if (field) {
        if (field.label === 'bài') {
          finishQuestion();
          state.lesson = field.value;
        } else if (field.label === 'cấp') {
          finishQuestion();
          state.level = field.value;
        } else if (field.label === 'tranh') {
          finishQuestion();
          state.imageRef = field.value;
        } else if (field.label === 'câu') {
          finishQuestion();
          const numberMatch = field.value.match(/^(\d+)\s*:\s*(.*)$/);
          current = {
            number: numberMatch?.[1] || String(questions.length + 1),
            question: numberMatch ? cleanText(numberMatch[2]) : field.value,
            reading: '',
            meaning: '',
            sample: '',
            imageRef: state.imageRef,
            lesson: state.lesson,
            level: state.level,
            mode: state.mode,
            answers: {},
            notes: ''
          };
        } else if (current) {
          if (field.label === 'đọc') current.reading = field.value;
          else if (field.label === 'nghĩa') current.meaning = field.value;
          else if (field.label.startsWith('ý')) {
            const answerNumber = field.label.match(/\d+/)?.[0] || '1';
            current.answers[answerNumber] = field.value.split('|').map(cleanText).filter(Boolean);
          } else if (field.label === 'mẫu') current.sample = field.value;
          else if (field.label === 'chế độ') current.mode = field.value || 'trả lời';
          else if (field.label === 'ghi chú') current.notes = field.value;
        } else if (field.label === 'chế độ') {
          state.mode = field.value || 'trả lời';
        }
      }
    }

    if (imageIds.length) {
      if (!state.imageRef) {
        throw new Error('Phát hiện ảnh nhúng trong DOCX nhưng chưa có dòng "Tranh:" phía trước để xác định tranh.');
      }
      const stem = fileStem(state.imageRef);
      const relId = imageIds.find((id) => relationships.has(id));
      if (relId) {
        const target = relationships.get(relId);
        if (!imageTargets.has(stem)) {
          imageTargets.set(stem, target);
        } else if (imageTargets.get(stem) !== target) {
          ambiguousStems.add(stem);
        }
      }
    }
  });
  finishQuestion();

  if (ambiguousStems.size) {
    throw new Error(
      `Không thể ghép chắc chắn ảnh cho: ${Array.from(ambiguousStems).join(', ')} vì cùng tên Tranh nhưng có nhiều ảnh khác nhau. Hãy đặt tên Tranh riêng cho từng ảnh.`
    );
  }

  if (!questions.length) {
    throw new Error('Không tìm thấy câu hỏi. Hãy dùng DOCX có các nhãn Bài:, Cấp:, Tranh:, Câu:, Ý: và Mẫu:.');
  }

  return { questions, imageTargets };
}

export async function importSpeakingDocx(file) {
  if (!file) throw new Error('Bạn chưa chọn file DOCX.');
  if (!file.name.toLowerCase().endsWith('.docx')) throw new Error('Chỉ hỗ trợ file .docx.');
  if (file.size > MAX_DOCX_BYTES) throw new Error('File DOCX vượt giới hạn 25 MB.');
  if (!window.JSZip) throw new Error('Thiếu thư viện đọc DOCX. Hãy tải lại trang và thử lại.');

  let zip;
  try {
    zip = await window.JSZip.loadAsync(file);
  } catch {
    throw new Error('Không mở được file. Hãy chắc chắn đây là DOCX hợp lệ, không phải DOC cũ.');
  }

  const documentEntry = zip.file('word/document.xml');
  const relationshipsEntry = zip.file('word/_rels/document.xml.rels');
  if (!documentEntry || !relationshipsEntry) throw new Error('DOCX thiếu nội dung Word hoặc danh sách ảnh.');

  const parsed = parseDocumentParagraphs(
    await documentEntry.async('string'),
    await relationshipsEntry.async('string')
  );

  const existingCourses = await loadUserCustomCourses();
  const courseId = `speaking_import_${fileStem(file.name).replace(/[^\p{L}\p{N}_-]+/gu, '_')}`;
  const previousCourse = existingCourses.find((course) => course.id === courseId);

  const groupedLessons = new Map();
  const imageSpecs = new Map();
  const referencedPages = new Set(parsed.questions.map((question) => fileStem(question.imageRef)));
  const missingPages = [];
  const mediaBlobByPath = new Map();

  for (const pageStem of referencedPages) {
    const target = parsed.imageTargets.get(pageStem);
    if (!target) {
      missingPages.push(pageStem);
      continue;
    }
    const mediaPath = `word/${target}`;
    const mediaEntry = zip.file(mediaPath);
    if (!mediaEntry) {
      missingPages.push(pageStem);
      continue;
    }
    if (!mediaBlobByPath.has(mediaPath)) {
      const bytes = await mediaEntry.async('uint8array');
      mediaBlobByPath.set(mediaPath, new Blob([bytes], { type: toImageMime(mediaPath) }));
    }
    const imageSpec = await saveImageBlobToIdb(mediaBlobByPath.get(mediaPath));
    imageSpecs.set(pageStem, imageSpec);
  }

  if (missingPages.length) {
    for (const image of imageSpecs.values()) await deleteImageBlobFromIdb(image?.blobKey);
    throw new Error(`DOCX chưa nhúng ảnh cho: ${missingPages.join(', ')}. Hãy chèn đúng ảnh ngay sau dòng Tranh tương ứng rồi lưu lại.`);
  }

  parsed.questions.forEach((question, index) => {
    const lessonKey = question.lesson;
    if (!groupedLessons.has(lessonKey)) groupedLessons.set(lessonKey, new Map());
    const pictures = groupedLessons.get(lessonKey);
    const pageKey = fileStem(question.imageRef);
    if (!pictures.has(pageKey)) {
      pictures.set(pageKey, {
        id: `${courseId}_${lessonKey}_${pageKey}`.replace(/[^\p{L}\p{N}_-]+/gu, '_'),
        title: question.imageRef,
        sourceNote: question.imageRef,
        image: imageSpecs.get(pageKey),
        questions: []
      });
    }
    pictures.get(pageKey).questions.push({
      id: `${courseId}_q${index + 1}`,
      number: question.number,
      level: question.level,
      phrase: question.question,
      reading: question.reading,
      meaning: question.meaning,
      sample: question.sample,
      mode: question.mode,
      notes: question.notes,
      lang: question.lang,
      semanticEvaluation: question.semanticEvaluation
    });
  });

  const lessonRecords = Array.from(groupedLessons.entries()).map(([lessonTitle, pictureMap], lessonIndex) => ({
    id: `${courseId}_lesson_${lessonIndex + 1}`,
    title: lessonTitle.startsWith('Bài') ? lessonTitle : `Bài ${lessonTitle}`,
    description: '',
    isBuiltIn: false,
    pictureSets: Array.from(pictureMap.values())
  }));

  const course = {
    id: courseId,
    code: file.name.replace(/\.docx$/i, ''),
    name: file.name.replace(/\.docx$/i, ''),
    isBuiltIn: false,
    isImportedSpeakingBank: true,
    lessons: lessonRecords
  };

  const nextCourses = existingCourses.filter((item) => item.id !== courseId);
  nextCourses.push(course);
  try {
    await saveUserCustomCourses(nextCourses);
  } catch (error) {
    for (const image of imageSpecs.values()) await deleteImageBlobFromIdb(image?.blobKey);
    throw new Error(`Không lưu được ngân hàng câu hỏi vào trình duyệt: ${error.message}`);
  }

  for (const lesson of previousCourse?.lessons || []) {
    for (const picture of lesson.pictureSets || []) {
      if (picture.image?.type === 'idb_blob') await deleteImageBlobFromIdb(picture.image.blobKey);
    }
  }

  return { course, questionCount: parsed.questions.length, pictureCount: imageSpecs.size };
}

export async function loadImportedSpeakingBanks() {
  const courses = await loadUserCustomCourses();
  return courses.filter((course) => course.isImportedSpeakingBank && Array.isArray(course.lessons));
}
