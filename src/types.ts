export type Member = {
  id: string;
  name: string;
  color: string;
  lat?: number;
  lng?: number;
  updatedAt?: number;
};

export type VoicePayload = {
  id: string;
  from: string;
  name: string;
  ext: string;
  b64: string;
  durationMs: number;
};
