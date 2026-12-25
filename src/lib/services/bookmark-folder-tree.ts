import type { BookmarkFolder } from "./types";

export const MAX_FOLDER_DEPTH = 2; // 0 = root, 1 = child, 2 = grandchild (3 levels total)

export function getFolderDepth(folders: BookmarkFolder[], folderId: string | null): number {
  if (!folderId) return -1;
  const byId = new Map(folders.map((f) => [f.id, f]));
  let depth = 0;
  let cur = byId.get(folderId);
  const visited = new Set<string>();
  while (cur && cur.parentId) {
    if (visited.has(cur.id)) break;
    visited.add(cur.id);
    const parent = byId.get(cur.parentId);
    if (!parent) break;
    depth += 1;
    cur = parent;
  }
  return depth;
}

export function getSubtreeHeight(folders: BookmarkFolder[], folderId: string): number {
  const childrenByParent = new Map<string, BookmarkFolder[]>();
  for (const f of folders) {
    if (!f.parentId) continue;
    const arr = childrenByParent.get(f.parentId) ?? [];
    arr.push(f);
    childrenByParent.set(f.parentId, arr);
  }
  const visited = new Set<string>();
  const walk = (id: string): number => {
    if (visited.has(id)) return 0;
    visited.add(id);
    const children = childrenByParent.get(id) ?? [];
    if (children.length === 0) return 0;
    return 1 + Math.max(...children.map((c) => walk(c.id)));
  };
  return walk(folderId);
}

export function getDescendantIds(folders: BookmarkFolder[], folderId: string): string[] {
  const childrenByParent = new Map<string, string[]>();
  for (const f of folders) {
    if (!f.parentId) continue;
    const arr = childrenByParent.get(f.parentId) ?? [];
    arr.push(f.id);
    childrenByParent.set(f.parentId, arr);
  }
  const result: string[] = [];
  const stack = [...(childrenByParent.get(folderId) ?? [])];
  const visited = new Set<string>([folderId]);
  while (stack.length > 0) {
    const id = stack.pop()!;
    if (visited.has(id)) continue;
    visited.add(id);
    result.push(id);
    const kids = childrenByParent.get(id);
    if (kids) stack.push(...kids);
  }
  return result;
}

export function getAncestorIds(folders: BookmarkFolder[], folderId: string): string[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const ancestors: string[] = [];
  const visited = new Set<string>([folderId]);
  let cur = byId.get(folderId);
  while (cur?.parentId) {
    if (visited.has(cur.parentId)) break;
    visited.add(cur.parentId);
    const parent = byId.get(cur.parentId);
    if (!parent) break;
    ancestors.push(parent.id);
    cur = parent;
  }
  return ancestors;
}

export function canNestFolder(
  folders: BookmarkFolder[],
  movingFolderId: string,
  targetParentId: string | null
): boolean {
  if (targetParentId === null) return true;
  if (movingFolderId === targetParentId) return false;
  const descendants = getDescendantIds(folders, movingFolderId);
  if (descendants.includes(targetParentId)) return false;
  const targetDepth = getFolderDepth(folders, targetParentId);
  if (targetDepth < 0) return false;
  const subtreeHeight = getSubtreeHeight(folders, movingFolderId);
  return targetDepth + 1 + subtreeHeight <= MAX_FOLDER_DEPTH;
}

export function canCreateSubfolder(folders: BookmarkFolder[], parentId: string): boolean {
  const depth = getFolderDepth(folders, parentId);
  return depth >= 0 && depth < MAX_FOLDER_DEPTH;
}

export function getSortedChildren(
  folders: BookmarkFolder[],
  parentId: string | null,
  showArchived: boolean
): BookmarkFolder[] {
  return folders
    .filter((f) => {
      if ((f.parentId ?? null) !== parentId) return false;
      if (showArchived) return f.archivedAt !== null;
      return f.archivedAt === null;
    })
    .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
}
