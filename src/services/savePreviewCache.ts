import { readPreview, writePreview } from './previewCache';

const name = 'mister-save-previews';
export const readSavePreview = (key: string) => readPreview(name, key);
export const writeSavePreview = (key: string, image?: Blob) => writePreview(name, 50, key, image);
