export interface DiscoveredScene {
  id: string;
  slug: string;
  label: string;
  fileName: string;
  title: string;
  grade: string;
  topic: string;
  topicLabel: string;
  chapter: string;
  summary: string;
  tags: string[];
  renderEngine: '2d' | '2.5d' | '3d';
  order: number;
  immersive: boolean;
  offlineHdr: boolean;
  entry: string;
  exportName: string;
  version: string;
  manifestRelPath: string;
  modelSpec: string | null;
  assets: Array<{ id: string; uri: string; type: string; sha256?: string; sizeBytes?: number }>;
  manifest: Record<string, unknown>;
}

export const COLLECTION_DIR: string;
export const LESSON_FILENAME_SUFFIX: string;
export function formatLessonFileName(label: string): string;
export function discoverScenes(rootDir?: string): DiscoveredScene[];
