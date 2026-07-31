/**
 * Type guards and utilities for File System Access API
 */

/**
 * Type guard for FileSystemDirectoryHandle
 */
export function isFileSystemDirectoryHandle(
  handle: unknown
): handle is FileSystemDirectoryHandle {
  return (
    handle !== null &&
    typeof handle === 'object' &&
    'kind' in handle &&
    (handle as FileSystemHandle).kind === 'directory'
  );
}

/**
 * Type guard for FileSystemFileHandle
 */
export function isFileSystemFileHandle(
  handle: unknown
): handle is FileSystemFileHandle {
  return (
    handle !== null &&
    typeof handle === 'object' &&
    'kind' in handle &&
    (handle as FileSystemHandle).kind === 'file'
  );
}

/**
 * Check if an entry is a directory
 */
export function isDirectoryEntry(
  entry: FileSystemEntry
): entry is FileSystemDirectoryEntry {
  return entry.isDirectory;
}

/**
 * Check if an entry is a file
 */
export function isFileEntry(entry: FileSystemEntry): entry is FileSystemFileEntry {
  return entry.isFile;
}