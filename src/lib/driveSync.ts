export const DRIVE_FILE_NAME = 'vibeai_memoria.json';

export class DriveAuthError extends Error {
  status: number;
  constructor(message = 'Sessão do Google expirada.', status = 401) {
    super(message);
    this.name = 'DriveAuthError';
    this.status = status;
  }
}

export interface DriveSavedMessage {
  role: 'user' | 'model';
  text: string;
  mediaLabel: string;
  timestamp: number;
}

export interface DriveMemoryPayload {
  app: 'VibeAI';
  version: 2;
  updatedAt: string;
  ownerEmail?: string;
  presetKey: string;
  systemPrompt: string;
  geminiVoice: string;
  voiceRate: number;
  messages: DriveSavedMessage[];
}

interface DriveFileSummary {
  id: string;
  name: string;
  modifiedTime?: string;
}

export async function findDriveMemoryFile(accessToken: string): Promise<DriveFileSummary | null> {
  const q = encodeURIComponent(`name='${DRIVE_FILE_NAME}' and trashed=false`);
  const url = `https://www.googleapis.com/drive/v3/files?q=${q}&spaces=drive&orderBy=modifiedTime desc&pageSize=1&fields=files(id,name,modifiedTime)`;
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (res.status === 401) {
    throw new DriveAuthError('Sessão do Google expirada. Entre novamente para acessar seu Drive.');
  }
  if (!res.ok) {
    throw new Error(`Erro ao buscar arquivo no Drive (${res.status}).`);
  }
  const data = (await res.json()) as { files?: DriveFileSummary[] };
  return data.files && data.files.length > 0 ? data.files[0] : null;
}

export async function loadMemoryFromDrive(
  accessToken: string
): Promise<{ fileId: string; modifiedTime?: string; payload: Partial<DriveMemoryPayload> } | null> {
  const file = await findDriveMemoryFile(accessToken);
  if (!file) return null;

  const res = await fetch(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?alt=media`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );
  if (res.status === 401) {
    throw new DriveAuthError('Sessão do Google expirada. Entre novamente para acessar seu Drive.');
  }
  if (!res.ok) {
    throw new Error(`Falha ao baixar histórico do Drive (${res.status}).`);
  }
  const payload = (await res.json()) as Partial<DriveMemoryPayload>;
  return { fileId: file.id, modifiedTime: file.modifiedTime, payload };
}

export async function saveMemoryToDrive(
  accessToken: string,
  payload: DriveMemoryPayload,
  existingFileId?: string
): Promise<{ fileId: string }> {
  let fileId = existingFileId || '';
  if (!fileId) {
    const found = await findDriveMemoryFile(accessToken);
    fileId = found?.id || '';
  }

  const metadata = fileId
    ? { name: DRIVE_FILE_NAME, mimeType: 'application/json' }
    : { name: DRIVE_FILE_NAME, mimeType: 'application/json' };
  const payloadStr = JSON.stringify(payload, null, 2);
  const boundary = `vibeai_boundary_${Date.now()}`;
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${payloadStr}\r\n` +
    `--${boundary}--`;

  const url = fileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(fileId)}?uploadType=multipart`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart';
  const method = fileId ? 'PATCH' : 'POST';

  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': `multipart/related; boundary=${boundary}`,
    },
    body,
  });

  if (res.status === 401) {
    throw new DriveAuthError('Sessão do Google expirada. Entre novamente para salvar no Drive.');
  }
  if (!res.ok) {
    throw new Error(`Falha ao salvar histórico no Drive (${res.status}).`);
  }
  const saved = (await res.json()) as { id?: string };
  return { fileId: saved?.id || fileId };
}
