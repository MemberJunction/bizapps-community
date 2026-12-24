import type { UserInfo } from '@memberjunction/core';

/**
 * Minimal structural view of a MemberJunction `EntityFieldInfo` needed for FLS read checks.
 * Accepts both real `EntityFieldInfo` instances and lightweight test doubles.
 */
export interface FlsFieldDescriptor {
  readonly Name: string;
  GetUserFieldPermissions(
    user: UserInfo,
    entityFieldSecurityEnabled: boolean,
  ): { readonly CanRead: boolean };
}

/**
 * Minimal structural view of a MemberJunction `EntityInfo` needed for FLS read checks.
 */
export interface FlsEntityDescriptor {
  readonly Name: string;
  readonly EnableFieldLevelSecurity: boolean;
  readonly Fields: ReadonlyArray<FlsFieldDescriptor>;
}

/**
 * Computes the list of field names the given `contextUser` may read on `entityInfo`.
 *
 * Fail-closed rules:
 * - If `contextUser` is null/undefined or lacks an `ID`, returns an empty array.
 * - If `entityInfo` is null/undefined, returns an empty array.
 * - When `EnableFieldLevelSecurity` is true, each field is evaluated via
 *   `field.GetUserFieldPermissions(contextUser, true).CanRead`. Any field whose check
 *   returns non-`true` or throws is excluded.
 */
export function ResolveReadableEntityFields(
  entityInfo: FlsEntityDescriptor | null | undefined,
  contextUser: UserInfo | null | undefined,
): string[] {
  if (!entityInfo || !contextUser || !contextUser.ID) {
    return [];
  }

  const readable: string[] = [];
  const flsEnabled = Boolean(entityInfo.EnableFieldLevelSecurity);
  for (const field of entityInfo.Fields) {
    if (!flsEnabled) {
      readable.push(field.Name);
      continue;
    }
    try {
      const perm = field.GetUserFieldPermissions(contextUser, true);
      if (perm?.CanRead === true) {
        readable.push(field.Name);
      }
    } catch {
      // Fail closed: omit any field whose permission evaluation throws.
    }
  }
  return readable;
}

/**
 * Returns a new shallow object containing ONLY keys that `contextUser` is permitted to read
 * on `entityInfo`, optionally narrowed further to `requestedFields`.
 *
 * Restricted or undeclared fields are completely omitted from the returned object (never
 * exposed as `null` or `undefined` properties that leak schema presence).
 */
export function ProjectRowWithFLS<T extends object>(
  row: T,
  entityInfo: FlsEntityDescriptor | null | undefined,
  contextUser: UserInfo | null | undefined,
  requestedFields?: ReadonlyArray<string>,
): Partial<T> {
  const readableFields = ResolveReadableEntityFields(entityInfo, contextUser);
  if (readableFields.length === 0) {
    return {};
  }

  const readableSet = new Set(readableFields.map((name) => name.toLowerCase()));
  const requestedSet =
    requestedFields && requestedFields.length > 0
      ? new Set(requestedFields.map((name) => name.toLowerCase()))
      : null;

  const source = row as Record<string, T[keyof T]>;
  const projected: Record<string, T[keyof T]> = {};

  for (const key of Object.keys(source)) {
    const lowerKey = key.toLowerCase();
    if (!readableSet.has(lowerKey)) {
      continue;
    }
    if (requestedSet && !requestedSet.has(lowerKey)) {
      continue;
    }
    projected[key] = source[key];
  }

  return projected as Partial<T>;
}

/**
 * Redacts all restricted fields from an array of entity rows for the given `contextUser`.
 */
export function ProjectRowsWithFLS<T extends object>(
  rows: ReadonlyArray<T>,
  entityInfo: FlsEntityDescriptor | null | undefined,
  contextUser: UserInfo | null | undefined,
  requestedFields?: ReadonlyArray<string>,
): Array<Partial<T>> {
  const readableFields = ResolveReadableEntityFields(entityInfo, contextUser);
  if (readableFields.length === 0) {
    return rows.map(() => ({}));
  }
  return rows.map((row) => ProjectRowWithFLS(row, entityInfo, contextUser, requestedFields));
}
