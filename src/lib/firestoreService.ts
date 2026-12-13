import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db } from '../firebase';
import { handleFirestoreError, OperationType } from './firestoreErrors';
import type {
  ActivityLog,
  AppSetting,
  ExamPaper,
  StudyDocument,
  UserProfile,
} from '../types';
import { ALL_SUPPORTED_SUBJECTS } from '../data/subjects';

function createId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

function getTimestampSeconds(ts: unknown): number {
  if (!ts) return 0;
  if (typeof ts === 'object' && ts !== null && 'seconds' in ts) {
    return Number((ts as { seconds: number }).seconds) || 0;
  }
  return 0;
}

export async function logUserActivity(
  ownerId: string,
  action: ActivityLog['action'],
  targetTitle: string,
  subject: string
): Promise<void> {
  const id = createId('act');
  const path = `activityLogs/${id}`;
  try {
    await setDoc(doc(db, 'activityLogs', id), {
      ownerId,
      action,
      targetTitle: targetTitle.slice(0, 220),
      subject: (subject || 'General').slice(0, 120),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function fetchUserDocuments(ownerId: string): Promise<StudyDocument[]> {
  try {
    const q = query(
      collection(db, 'documents'),
      where('ownerId', '==', ownerId),
      limit(60)
    );
    const snap = await getDocs(q);
    const docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as StudyDocument);
    return docs.sort((a, b) => getTimestampSeconds(b.createdAt) - getTimestampSeconds(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'documents');
  }
}

export async function saveExtractedDocument(
  ownerId: string,
  extracted: {
    title: string;
    fileName: string;
    fileType: StudyDocument['fileType'];
    fileSizeBytes: number;
    subject: string;
    detectedTopics: string[];
    pageCount: number;
    wordCount: number;
    extractionMethod: StudyDocument['extractionMethod'];
    summary: string;
    extractedText: string;
    chunks: Array<{ chunkIndex: number; pageRange: string; content: string }>;
  }
): Promise<StudyDocument> {
  const docId = createId('doc');
  const docPath = `documents/${docId}`;
  const docPayload = {
    ownerId,
    title: extracted.title.slice(0, 200),
    fileName: extracted.fileName.slice(0, 240),
    fileType: extracted.fileType,
    fileSizeBytes: extracted.fileSizeBytes,
    subject: extracted.subject.slice(0, 120),
    detectedTopics: extracted.detectedTopics.slice(0, 25),
    pageCount: Math.max(1, extracted.pageCount),
    wordCount: Math.max(0, extracted.wordCount),
    extractionMethod: extracted.extractionMethod,
    status: 'ready' as const,
    summary: extracted.summary.slice(0, 4000),
    extractedText: extracted.extractedText.slice(0, 250000),
    chunksCount: extracted.chunks.length,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'documents', docId), docPayload);

    // Store chunks in subcollection if multi-chunk
    if (extracted.chunks.length > 0) {
      const batch = writeBatch(db);
      for (const ch of extracted.chunks.slice(0, 40)) {
        const chunkId = `chunk_${ch.chunkIndex}`;
        batch.set(doc(db, 'documents', docId, 'chunks', chunkId), {
          ownerId,
          chunkIndex: ch.chunkIndex,
          pageRange: ch.pageRange.slice(0, 40),
          content: ch.content.slice(0, 75000),
          createdAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    await updateDoc(doc(db, 'users', ownerId), {
      documentsUploadedCount: increment(1),
      updatedAt: serverTimestamp(),
    });

    await logUserActivity(ownerId, 'document_uploaded', docPayload.title, docPayload.subject);

    return {
      id: docId,
      ...docPayload,
      createdAt: { seconds: Math.floor(Date.now() / 1000) },
      updatedAt: { seconds: Math.floor(Date.now() / 1000) },
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, docPath);
  }
}

const documentFullTextCache = new Map<string, string>();
const inFlightFullTextFetches = new Map<string, Promise<string>>();
const MAX_FULL_TEXT_CACHE_ENTRIES = 30;

export async function fetchDocumentFullText(docItem: StudyDocument): Promise<string> {
  if (docItem.chunksCount <= 1) {
    return docItem.extractedText;
  }

  const cacheKey = `${docItem.id}:${docItem.chunksCount}:${docItem.wordCount}`;
  const cached = documentFullTextCache.get(cacheKey);
  if (cached !== undefined) {
    return cached;
  }

  const pending = inFlightFullTextFetches.get(cacheKey);
  if (pending) {
    return pending;
  }

  const fetchPromise = (async () => {
    try {
      const q = query(collection(db, 'documents', docItem.id, 'chunks'), limit(50));
      const snap = await getDocs(q);
      if (snap.empty) return docItem.extractedText;
      const chunks = snap.docs
        .map((d) => d.data() as { chunkIndex: number; content: string })
        .sort((a, b) => a.chunkIndex - b.chunkIndex);
      const fullText = chunks.map((c) => c.content).join('\n\n');
      if (documentFullTextCache.size >= MAX_FULL_TEXT_CACHE_ENTRIES) {
        const oldestKey = documentFullTextCache.keys().next().value;
        if (oldestKey) documentFullTextCache.delete(oldestKey);
      }
      documentFullTextCache.set(cacheKey, fullText);
      return fullText;
    } catch {
      return docItem.extractedText;
    } finally {
      inFlightFullTextFetches.delete(cacheKey);
    }
  })();

  inFlightFullTextFetches.set(cacheKey, fetchPromise);
  return fetchPromise;
}

export async function deleteStudyDocument(
  docId: string,
  title: string,
  subject: string,
  ownerId: string
): Promise<void> {
  const path = `documents/${docId}`;
  try {
    await deleteDoc(doc(db, 'documents', docId));
    for (const key of documentFullTextCache.keys()) {
      if (key.startsWith(`${docId}:`)) {
        documentFullTextCache.delete(key);
      }
    }
    await logUserActivity(ownerId, 'document_deleted', title, subject);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchUserPapers(ownerId: string): Promise<ExamPaper[]> {
  try {
    const q = query(
      collection(db, 'papers'),
      where('ownerId', '==', ownerId),
      limit(60)
    );
    const snap = await getDocs(q);
    const papers = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as ExamPaper);
    return papers.sort((a, b) => getTimestampSeconds(b.updatedAt) - getTimestampSeconds(a.updatedAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'papers');
  }
}

export async function saveNewExamPaper(
  ownerId: string,
  paperData: Omit<ExamPaper, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>
): Promise<ExamPaper> {
  const paperId = createId('paper');
  const path = `papers/${paperId}`;
  const payload = {
    ...paperData,
    ownerId,
    title: paperData.title.slice(0, 220),
    institutionName: paperData.institutionName.slice(0, 200),
    subject: paperData.subject.slice(0, 120),
    courseCode: paperData.courseCode.slice(0, 40),
    classOrSemester: paperData.classOrSemester.slice(0, 80),
    examType: paperData.examType.slice(0, 80),
    examDate: paperData.examDate.slice(0, 40),
    academicLevel: paperData.academicLevel.slice(0, 60),
    language: paperData.language.slice(0, 40),
    sourceDocumentIds: paperData.sourceDocumentIds.slice(0, 10),
    sourceDocumentTitles: paperData.sourceDocumentTitles.slice(0, 10),
    topics: paperData.topics.slice(0, 30),
    instructions: paperData.instructions.slice(0, 15),
    sections: paperData.sections.slice(0, 12),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'papers', paperId), payload);
    await updateDoc(doc(db, 'users', ownerId), {
      papersGeneratedCount: increment(1),
      updatedAt: serverTimestamp(),
    });
    await logUserActivity(ownerId, 'paper_generated', payload.title, payload.subject);

    return {
      id: paperId,
      ...payload,
      createdAt: { seconds: Math.floor(Date.now() / 1000) },
      updatedAt: { seconds: Math.floor(Date.now() / 1000) },
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function updateSavedExamPaper(
  paperId: string,
  paper: ExamPaper,
  ownerId: string
): Promise<void> {
  const path = `papers/${paperId}`;
  try {
    await updateDoc(doc(db, 'papers', paperId), {
      title: paper.title.slice(0, 220),
      institutionName: paper.institutionName.slice(0, 200),
      subject: paper.subject.slice(0, 120),
      courseCode: paper.courseCode.slice(0, 40),
      classOrSemester: paper.classOrSemester.slice(0, 80),
      examType: paper.examType.slice(0, 80),
      examDate: paper.examDate.slice(0, 40),
      academicLevel: paper.academicLevel.slice(0, 60),
      difficulty: paper.difficulty,
      language: paper.language.slice(0, 40),
      durationMinutes: paper.durationMinutes,
      totalMarks: paper.totalMarks,
      topics: paper.topics.slice(0, 30),
      instructions: paper.instructions.slice(0, 15),
      includeAnswerKey: paper.includeAnswerKey,
      includeDetailedSolutions: paper.includeDetailedSolutions,
      sections: paper.sections.slice(0, 12),
      updatedAt: serverTimestamp(),
    });
    await logUserActivity(ownerId, 'paper_edited', paper.title, paper.subject);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function duplicateExamPaper(
  paper: ExamPaper,
  ownerId: string
): Promise<ExamPaper> {
  const paperId = createId('paper');
  const path = `papers/${paperId}`;
  const { id: _oldId, createdAt: _c, updatedAt: _u, ...rest } = paper;
  const payload = {
    ...rest,
    ownerId,
    title: `${paper.title} (Copy)`.slice(0, 220),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'papers', paperId), payload);
    await logUserActivity(ownerId, 'paper_duplicated', payload.title, payload.subject);
    return {
      id: paperId,
      ...payload,
      createdAt: { seconds: Math.floor(Date.now() / 1000) },
      updatedAt: { seconds: Math.floor(Date.now() / 1000) },
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}

export async function deleteExamPaper(
  paperId: string,
  title: string,
  subject: string,
  ownerId: string
): Promise<void> {
  const path = `papers/${paperId}`;
  try {
    await deleteDoc(doc(db, 'papers', paperId));
    await logUserActivity(ownerId, 'paper_deleted', title, subject);
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
}

export async function fetchUserActivityLogs(ownerId: string): Promise<ActivityLog[]> {
  try {
    const q = query(
      collection(db, 'activityLogs'),
      where('ownerId', '==', ownerId),
      limit(30)
    );
    const snap = await getDocs(q);
    const logs = snap.docs.map((d) => ({ id: d.id, ...d.data() }) as ActivityLog);
    return logs.sort((a, b) => getTimestampSeconds(b.createdAt) - getTimestampSeconds(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'activityLogs');
  }
}

export async function submitContactMessage(data: {
  name: string;
  email: string;
  institution: string;
  message: string;
}): Promise<void> {
  const msgId = createId('msg');
  try {
    await setDoc(doc(db, 'contactMessages', msgId), {
      name: data.name.trim().slice(0, 120),
      email: data.email.trim().slice(0, 200),
      institution: data.institution.trim().slice(0, 180),
      message: data.message.trim().slice(0, 2000),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `contactMessages/${msgId}`);
  }
}

// Admin operations
export async function fetchAllUsersAdmin(): Promise<UserProfile[]> {
  try {
    const snap = await getDocs(query(collection(db, 'users'), limit(100)));
    return snap.docs.map((d) => d.data() as UserProfile);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'users');
  }
}

export async function fetchContactMessagesAdmin(): Promise<
  Array<{ id: string; name: string; email: string; institution: string; message: string; createdAt?: unknown }>
> {
  try {
    const snap = await getDocs(query(collection(db, 'contactMessages'), limit(50)));
    return snap.docs
      .map((d) => ({ id: d.id, ...d.data() }) as {
        id: string;
        name: string;
        email: string;
        institution: string;
        message: string;
        createdAt?: unknown;
      })
      .sort((a, b) => getTimestampSeconds(b.createdAt) - getTimestampSeconds(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'contactMessages');
  }
}

export async function fetchAppSettings(): Promise<AppSetting> {
  const defaults: AppSetting = {
    defaultModel: 'gemini-4-hydrogen',
    maxUploadSizeMb: 25,
    supportedSubjects: ALL_SUPPORTED_SUBJECTS,
    maintenanceMode: false,
  };
  try {
    const snap = await getDoc(doc(db, 'appSettings', 'global'));
    if (snap.exists()) {
      return snap.data() as AppSetting;
    }
    return defaults;
  } catch {
    return defaults;
  }
}

export async function saveAppSettingsAdmin(settings: Omit<AppSetting, 'updatedAt'>): Promise<void> {
  try {
    await setDoc(doc(db, 'appSettings', 'global'), {
      defaultModel: settings.defaultModel.slice(0, 80),
      maxUploadSizeMb: Math.min(100, Math.max(1, Math.round(settings.maxUploadSizeMb))),
      supportedSubjects: settings.supportedSubjects.slice(0, 80),
      maintenanceMode: Boolean(settings.maintenanceMode),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'appSettings/global');
  }
}

export async function updateUserRoleAdmin(uid: string, role: 'educator' | 'student' | 'admin'): Promise<void> {
  try {
    await updateDoc(doc(db, 'users', uid), {
      role,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}
