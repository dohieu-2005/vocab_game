/**
 * ============================================================================
 * TẦNG LƯU TRỮ CỤC BỘ INDEXEDDB & KIỂM TRA SCHEMA SAO LƯU JSON
 * ============================================================================
 */

import { DEFAULT_SPEAKING_CATALOG, SPEAKING_SCHEMA_VERSION } from './speakingData.js';

const DB_NAME = 'JPD_Speaking_Catalog_DB';
const DB_VERSION = 1;
const STORE_CATALOG = 'catalog_store';
const STORE_IMAGES = 'image_blobs';
const USER_CATALOG_RECORD_KEY = 'user_custom_courses_v2';

const MAX_SINGLE_IMAGE_BYTES = 3 * 1024 * 1024;
const MAX_IMPORT_JSON_BYTES = 25 * 1024 * 1024;

let dbPromise = null;
const activeObjectUrls = new Set();

function openSpeakingDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Trình duyệt không hỗ trợ IndexedDB.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_CATALOG)) {
        db.createObjectStore(STORE_CATALOG);
      }
      if (!db.objectStoreNames.contains(STORE_IMAGES)) {
        db.createObjectStore(STORE_IMAGES);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Không thể mở IndexedDB.'));
  });
  return dbPromise;
}

async function idbGet(storeName, key) {
  const db = await openSpeakingDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const req = tx.objectStore(storeName).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut(storeName, key, value) {
  const db = await openSpeakingDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

async function idbDelete(storeName, key) {
  const db = await openSpeakingDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readwrite');
    tx.objectStore(storeName).delete(key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveImageBlobToIdb(fileOrBlob) {
  if (!fileOrBlob) return null;
  if (fileOrBlob.size > MAX_SINGLE_IMAGE_BYTES) {
    throw new Error('Ảnh vượt quá giới hạn 3MB. Vui lòng chọn ảnh nhẹ hơn.');
  }
  const blobKey = `img_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  await idbPut(STORE_IMAGES, blobKey, fileOrBlob);
  return { type: 'idb_blob', blobKey };
}

export async function deleteImageBlobFromIdb(blobKey) {
  if (!blobKey) return;
  try {
    await idbDelete(STORE_IMAGES, blobKey);
  } catch {}
}

export function revokeAllCreatedImageUrls() {
  activeObjectUrls.forEach((url) => {
    try {
      URL.revokeObjectURL(url);
    } catch {}
  });
  activeObjectUrls.clear();
}

export async function resolveImageDisplaySrc(imageSpec) {
  if (!imageSpec || typeof imageSpec !== 'object') return '';
  if (imageSpec.type === 'url' && typeof imageSpec.src === 'string') {
    return imageSpec.src;
  }
  if (imageSpec.type === 'idb_blob' && typeof imageSpec.blobKey === 'string') {
    try {
      const blob = await idbGet(STORE_IMAGES, imageSpec.blobKey);
      if (blob instanceof Blob) {
        const objUrl = URL.createObjectURL(blob);
        activeObjectUrls.add(objUrl);
        return objUrl;
      }
    } catch {}
  }
  return '';
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không đọc được dữ liệu ảnh.'));
    reader.readAsDataURL(blob);
  });
}

function dataUrlToBlob(dataUrl) {
  const parts = String(dataUrl || '').split(',');
  if (parts.length !== 2 || !parts[0].startsWith('data:image/')) {
    throw new Error('Chuỗi ảnh nhúng không hợp lệ.');
  }
  const mimeMatch = parts[0].match(/data:(image\/[a-zA-Z0-9.+-]+);base64/);
  if (!mimeMatch) {
    throw new Error('Định dạng ảnh nhúng không được hỗ trợ.');
  }
  const mime = mimeMatch[1];
  const binaryStr = atob(parts[1]);
  const bytes = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i += 1) {
    bytes[i] = binaryStr.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export async function loadUserCustomCourses() {
  try {
    const saved = await idbGet(STORE_CATALOG, USER_CATALOG_RECORD_KEY);
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

export async function saveUserCustomCourses(customCourses) {
  await idbPut(STORE_CATALOG, USER_CATALOG_RECORD_KEY, customCourses);
}

export async function getMergedSpeakingCatalog() {
  const builtInCourses = JSON.parse(JSON.stringify(DEFAULT_SPEAKING_CATALOG.courses));
  const userCourses = await loadUserCustomCourses();

  const mergedMap = new Map();

  builtInCourses.forEach((course) => {
    course.isBuiltIn = true;
    mergedMap.set(course.id, course);
  });

  userCourses.forEach((uCourse) => {
    if (!mergedMap.has(uCourse.id)) {
      mergedMap.set(uCourse.id, { ...uCourse, isBuiltIn: false });
      return;
    }

    const targetCourse = mergedMap.get(uCourse.id);
    const lessonMap = new Map(targetCourse.lessons.map((l) => [l.id, l]));

    (uCourse.lessons || []).forEach((uLesson) => {
      if (!lessonMap.has(uLesson.id)) {
        const cleanLesson = { ...uLesson, isBuiltIn: false };
        targetCourse.lessons.push(cleanLesson);
        lessonMap.set(uLesson.id, cleanLesson);
      } else {
        const targetLesson = lessonMap.get(uLesson.id);
        const existingPicIds = new Set(targetLesson.pictureSets.map((p) => p.id));
        (uLesson.pictureSets || []).forEach((uPic) => {
          if (!existingPicIds.has(uPic.id)) {
            targetLesson.pictureSets.push({ ...uPic, isBuiltIn: false });
          }
        });
      }
    });
  });

  return {
    schemaVersion: SPEAKING_SCHEMA_VERSION,
    courses: Array.from(mergedMap.values())
  };
}

export async function createCustomCourse({ code, name }) {
  const cleanCode = String(code || '').trim().toUpperCase();
  const cleanName = String(name || '').trim();
  if (!cleanCode || !cleanName) {
    throw new Error('Vui lòng nhập đầy đủ Mã môn (VD: JPD123) và Tên môn học.');
  }

  const merged = await getMergedSpeakingCatalog();
  if (merged.courses.some((c) => c.code.toUpperCase() === cleanCode)) {
    throw new Error(`Mã môn "${cleanCode}" đã tồn tại.`);
  }

  const newCourse = {
    id: `course_custom_${Date.now()}`,
    code: cleanCode,
    name: cleanName,
    isBuiltIn: false,
    examBlueprint: {
      title: `Form thi thử ${cleanCode}`,
      note: 'Cấu trúc thi thử mặc định có thể điều chỉnh.',
      sections: [
        {
          id: `${cleanCode}_sec_qa`,
          type: 'qa',
          title: `Phần 1: Hỏi đáp theo bộ tranh (${cleanCode})`,
          maxScore: 90,
          questionCount: 4,
          selectionRule: 'single_picture_set'
        },
        {
          id: `${cleanCode}_sec_pres`,
          type: 'checklist',
          title: 'Phần 2: Tự đánh giá tác phong & diễn đạt',
          maxScore: 10,
          criteria: [
            'Phát âm rõ ràng, ngắt nghỉ hợp lý.',
            'Tốc độ nói tự nhiên, trôi chảy.',
            'Sử dụng đúng mẫu ngữ pháp của bài.'
          ]
        }
      ]
    },
    readingPassages: [],
    warmupQuestions: [],
    lessons: []
  };

  const userCourses = await loadUserCustomCourses();
  userCourses.push(newCourse);
  await saveUserCustomCourses(userCourses);
  return newCourse;
}

export async function createCustomLesson(courseId, { title, description }) {
  const cleanTitle = String(title || '').trim();
  if (!cleanTitle) {
    throw new Error('Vui lòng nhập tên Bài / Chủ đề mới.');
  }

  const merged = await getMergedSpeakingCatalog();
  const targetCourse = merged.courses.find((c) => c.id === courseId);
  if (!targetCourse) {
    throw new Error('Không tìm thấy môn học được chọn.');
  }

  const userCourses = await loadUserCustomCourses();
  let uCourse = userCourses.find((c) => c.id === courseId);
  if (!uCourse) {
    uCourse = {
      id: targetCourse.id,
      code: targetCourse.code,
      name: targetCourse.name,
      isBuiltIn: false,
      lessons: []
    };
    userCourses.push(uCourse);
  }

  const newLesson = {
    id: `lesson_custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: cleanTitle,
    description: String(description || '').trim(),
    isBuiltIn: false,
    pictureSets: []
  };

  uCourse.lessons.push(newLesson);
  await saveUserCustomCourses(userCourses);
  return newLesson;
}

export async function upsertCustomPictureSet(courseId, lessonId, pictureSetData) {
  if (!pictureSetData || !String(pictureSetData.title || '').trim()) {
    throw new Error('Vui lòng nhập tên bộ tranh.');
  }
  if (!Array.isArray(pictureSetData.questions) || pictureSetData.questions.length === 0) {
    throw new Error('Bộ tranh cần có ít nhất 1 câu hỏi.');
  }

  const merged = await getMergedSpeakingCatalog();
  const targetCourse = merged.courses.find((c) => c.id === courseId);
  const targetLesson = targetCourse?.lessons.find((l) => l.id === lessonId);
  if (!targetCourse || !targetLesson) {
    throw new Error('Không tìm thấy Môn học hoặc Bài/Chủ đề đích.');
  }

  const builtInCourse = DEFAULT_SPEAKING_CATALOG.courses.find((c) => c.id === courseId);
  const isBuiltInPic = builtInCourse?.lessons.some((l) =>
    l.pictureSets.some((p) => p.id === pictureSetData.id)
  );
  if (isBuiltInPic) {
    throw new Error('Không được sửa trực tiếp bộ tranh mặc định JPD113. Hãy dùng nút "Nhân bản để tùy chỉnh".');
  }

  const userCourses = await loadUserCustomCourses();
  let uCourse = userCourses.find((c) => c.id === courseId);
  if (!uCourse) {
    uCourse = {
      id: targetCourse.id,
      code: targetCourse.code,
      name: targetCourse.name,
      isBuiltIn: false,
      lessons: []
    };
    userCourses.push(uCourse);
  }

  let uLesson = uCourse.lessons.find((l) => l.id === lessonId);
  if (!uLesson) {
    uLesson = {
      id: targetLesson.id,
      title: targetLesson.title,
      description: targetLesson.description || '',
      isBuiltIn: false,
      pictureSets: []
    };
    uCourse.lessons.push(uLesson);
  }

  const picId = pictureSetData.id || `pic_custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const record = {
    ...pictureSetData,
    id: picId,
    isBuiltIn: false
  };

  const existingIdx = uLesson.pictureSets.findIndex((p) => p.id === picId);
  if (existingIdx >= 0) {
    const oldImg = uLesson.pictureSets[existingIdx].image;
    if (
      oldImg?.type === 'idb_blob' &&
      oldImg.blobKey &&
      oldImg.blobKey !== record.image?.blobKey
    ) {
      await deleteImageBlobFromIdb(oldImg.blobKey);
    }
    uLesson.pictureSets[existingIdx] = record;
  } else {
    uLesson.pictureSets.push(record);
  }

  await saveUserCustomCourses(userCourses);
  return record;
}

export async function cloneBuiltInPictureSet(courseId, lessonId, builtInPicSet) {
  const clonedQuestions = (builtInPicSet.questions || []).map((q, idx) => ({
    ...JSON.parse(JSON.stringify(q)),
    id: `q_clone_${Date.now()}_${idx}_${Math.random().toString(36).slice(2, 5)}`
  }));

  const clonedPic = {
    id: `pic_clone_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    title: `${builtInPicSet.title} (Bản sao tùy chỉnh)`,
    sourceNote: builtInPicSet.sourceNote || '',
    image: builtInPicSet.image ? { ...builtInPicSet.image } : { type: 'none' },
    hints: Array.isArray(builtInPicSet.hints) ? [...builtInPicSet.hints] : [],
    isBuiltIn: false,
    questions: clonedQuestions
  };

  return upsertCustomPictureSet(courseId, lessonId, clonedPic);
}

export async function deleteCustomPictureSet(courseId, lessonId, pictureSetId) {
  const builtInCourse = DEFAULT_SPEAKING_CATALOG.courses.find((c) => c.id === courseId);
  const isBuiltInPic = builtInCourse?.lessons.some((l) =>
    l.pictureSets.some((p) => p.id === pictureSetId)
  );
  if (isBuiltInPic) {
    throw new Error('Dữ liệu gốc JPD113 được bảo vệ và không thể xóa.');
  }

  const userCourses = await loadUserCustomCourses();
  const uCourse = userCourses.find((c) => c.id === courseId);
  const uLesson = uCourse?.lessons.find((l) => l.id === lessonId);
  if (!uLesson) return;

  const targetPic = uLesson.pictureSets.find((p) => p.id === pictureSetId);
  if (targetPic?.image?.type === 'idb_blob' && targetPic.image.blobKey) {
    await deleteImageBlobFromIdb(targetPic.image.blobKey);
  }

  uLesson.pictureSets = uLesson.pictureSets.filter((p) => p.id !== pictureSetId);
  await saveUserCustomCourses(userCourses);
}

export async function exportUserCatalogPackage() {
  const userCourses = await loadUserCustomCourses();
  const exportCourses = JSON.parse(JSON.stringify(userCourses));

  for (const course of exportCourses) {
    for (const lesson of course.lessons || []) {
      for (const pic of lesson.pictureSets || []) {
        if (pic.image?.type === 'idb_blob' && pic.image.blobKey) {
          const blob = await idbGet(STORE_IMAGES, pic.image.blobKey);
          if (blob instanceof Blob) {
            pic.image.portableDataUrl = await blobToDataUrl(blob);
          }
        }
      }
    }
  }

  return {
    schemaVersion: SPEAKING_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    courses: exportCourses
  };
}

export async function validateAndImportCatalogFile(file) {
  if (!file) throw new Error('Chưa chọn tệp sao lưu.');
  if (file.size > MAX_IMPORT_JSON_BYTES) {
    throw new Error('Tệp JSON vượt quá giới hạn 25MB. Nhập thất bại, dữ liệu hiện có được giữ nguyên.');
  }

  let parsed;
  try {
    const text = await file.text();
    parsed = JSON.parse(text);
  } catch {
    throw new Error('Tệp không đúng định dạng JSON hợp lệ. Dữ liệu hiện có được giữ nguyên.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Cấu trúc gốc JSON không hợp lệ.');
  }
  if (parsed.schemaVersion !== SPEAKING_SCHEMA_VERSION) {
    throw new Error(
      `Phiên bản schema không tương thích (nhận được: ${parsed.schemaVersion ?? 'không rõ'}, yêu cầu: ${SPEAKING_SCHEMA_VERSION}).`
    );
  }
  if (!Array.isArray(parsed.courses)) {
    throw new Error('Thiếu mảng "courses" trong tệp JSON.');
  }

  const currentCatalog = await getMergedSpeakingCatalog();
  const existingCourseIds = new Set(currentCatalog.courses.map((c) => c.id));
  const existingLessonIds = new Set();
  const existingPicIds = new Set();

  currentCatalog.courses.forEach((c) => {
    (c.lessons || []).forEach((l) => {
      existingLessonIds.add(l.id);
      (l.pictureSets || []).forEach((p) => existingPicIds.add(p.id));
    });
  });

  const errors = [];
  const preparedCourses = [];

  for (let cIdx = 0; cIdx < parsed.courses.length; cIdx += 1) {
    const c = parsed.courses[cIdx];
    if (!c || typeof c !== 'object' || typeof c.id !== 'string' || typeof c.code !== 'string' || typeof c.name !== 'string') {
      errors.push(`Môn học vị trí #${cIdx + 1} thiếu id, code hoặc name.`);
      continue;
    }
    if (!Array.isArray(c.lessons)) {
      errors.push(`Môn học "${c.name}" thiếu danh sách bài học (lessons).`);
      continue;
    }

    const isBuiltInCourse = DEFAULT_SPEAKING_CATALOG.courses.some((bc) => bc.id === c.id);
    if (!isBuiltInCourse && existingCourseIds.has(c.id)) {
      errors.push(`Trùng ID môn học "${c.id}" (${c.name}) với dữ liệu đã có.`);
    }

    const cleanLessons = [];
    for (let lIdx = 0; lIdx < c.lessons.length; lIdx += 1) {
      const l = c.lessons[lIdx];
      if (!l || typeof l !== 'object' || typeof l.id !== 'string' || typeof l.title !== 'string' || !Array.isArray(l.pictureSets)) {
        errors.push(`Bài học #${lIdx + 1} trong môn "${c.name}" sai kiểu dữ liệu.`);
        continue;
      }

      const isBuiltInLesson = DEFAULT_SPEAKING_CATALOG.courses.some((bc) =>
        bc.lessons.some((bl) => bl.id === l.id)
      );
      if (!isBuiltInLesson && existingLessonIds.has(l.id)) {
        errors.push(`Trùng ID bài học "${l.id}" (${l.title}) với dữ liệu đã có.`);
      }

      const cleanPics = [];
      for (let pIdx = 0; pIdx < l.pictureSets.length; pIdx += 1) {
        const p = l.pictureSets[pIdx];
        if (!p || typeof p !== 'object' || typeof p.id !== 'string' || typeof p.title !== 'string' || !Array.isArray(p.questions)) {
          errors.push(`Bộ tranh #${pIdx + 1} trong bài "${l.title}" sai kiểu dữ liệu.`);
          continue;
        }
        if (existingPicIds.has(p.id)) {
          errors.push(`Trùng ID bộ tranh "${p.id}" (${p.title}). Hãy xóa bộ cũ hoặc đổi ID trước khi nhập.`);
          continue;
        }
        if (p.questions.length === 0) {
          errors.push(`Bộ tranh "${p.title}" không có câu hỏi nào.`);
          continue;
        }

        let normalizedImage = { type: 'none' };
        let pendingBlob = null;

        if (p.image && typeof p.image === 'object') {
          if (p.image.type === 'url') {
            if (typeof p.image.src !== 'string' || !p.image.src.trim()) {
              errors.push(`Bộ tranh "${p.title}" có image.type="url" nhưng thiếu "src".`);
            } else {
              normalizedImage = { type: 'url', src: p.image.src.trim() };
            }
          } else if (p.image.type === 'idb_blob') {
            if (typeof p.image.portableDataUrl === 'string' && p.image.portableDataUrl.startsWith('data:image/')) {
              try {
                const blob = dataUrlToBlob(p.image.portableDataUrl);
                if (blob.size > MAX_SINGLE_IMAGE_BYTES) {
                  errors.push(`Ảnh trong bộ tranh "${p.title}" vượt quá 3MB.`);
                } else {
                  pendingBlob = blob;
                }
              } catch (imgErr) {
                errors.push(`Ảnh trong bộ tranh "${p.title}" bị lỗi: ${imgErr.message}`);
              }
            } else {
              normalizedImage = { type: 'none' };
            }
          } else if (p.image.type !== 'none') {
            errors.push(`Bộ tranh "${p.title}" có kiểu ảnh "${p.image.type}" không hợp lệ.`);
          }
        }

        cleanPics.push({
          rawPic: {
            id: p.id,
            title: p.title,
            sourceNote: String(p.sourceNote || ''),
            image: normalizedImage,
            hints: Array.isArray(p.hints) ? p.hints.map((h) => String(h)) : [],
            isBuiltIn: false,
            questions: p.questions
          },
          pendingBlob
        });
      }

      cleanLessons.push({
        id: l.id,
        title: l.title,
        description: String(l.description || ''),
        isBuiltIn: false,
        cleanPics
      });
    }

    preparedCourses.push({
      id: c.id,
      code: c.code,
      name: c.name,
      isBuiltIn: false,
      examBlueprint: c.examBlueprint,
      readingPassages: Array.isArray(c.readingPassages) ? c.readingPassages : [],
      warmupQuestions: Array.isArray(c.warmupQuestions) ? c.warmupQuestions : [],
      cleanLessons
    });
  }

  if (errors.length > 0) {
    throw new Error(`Tệp sao lưu không hợp lệ (${errors.length} lỗi):\n• ${errors.slice(0, 5).join('\n• ')}`);
  }

  const userCourses = await loadUserCustomCourses();
  let importedPicCount = 0;

  for (const prepC of preparedCourses) {
    let targetCourse = userCourses.find((uc) => uc.id === prepC.id);
    if (!targetCourse) {
      targetCourse = {
        id: prepC.id,
        code: prepC.code,
        name: prepC.name,
        isBuiltIn: false,
        ...(prepC.examBlueprint ? { examBlueprint: prepC.examBlueprint } : {}),
        readingPassages: prepC.readingPassages,
        warmupQuestions: prepC.warmupQuestions,
        lessons: []
      };
      userCourses.push(targetCourse);
    }

    for (const prepL of prepC.cleanLessons) {
      let targetLesson = targetCourse.lessons.find((ul) => ul.id === prepL.id);
      if (!targetLesson) {
        targetLesson = {
          id: prepL.id,
          title: prepL.title,
          description: prepL.description,
          isBuiltIn: false,
          pictureSets: []
        };
        targetCourse.lessons.push(targetLesson);
      }

      for (const item of prepL.cleanPics) {
        if (item.pendingBlob) {
          item.rawPic.image = await saveImageBlobToIdb(item.pendingBlob);
        }
        targetLesson.pictureSets.push(item.rawPic);
        importedPicCount += 1;
      }
    }
  }

  await saveUserCustomCourses(userCourses);
  return { importedCourseCount: preparedCourses.length, importedPicCount };
}
