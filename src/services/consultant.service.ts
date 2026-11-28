import { eq, and, count as drizzleCount, desc, inArray, ne } from 'drizzle-orm';
import { db } from '../db';
import { consultantProfiles, users, projectAllocations, projects, clients } from '../db/schema';
import { appError } from '../utils/app-error';
import type { PaginationParams } from '../types/pagination.types';
import { buildMeta } from '../utils/pagination';

const CONSULTANT = {
  NOT_FOUND: { message: 'Perfil de consultor não encontrado.', code: 'CONSULTANT_PROFILE_NOT_FOUND' },
  USER_NOT_FOUND: { message: 'Usuário não encontrado.', code: 'USER_NOT_FOUND' },
  ALREADY_EXISTS: { message: 'Este usuário já possui perfil de consultor.', code: 'CONSULTANT_PROFILE_ALREADY_EXISTS' },
} as const;

export async function listConsultants(params: PaginationParams) {
  const { page, limit } = params;
  const offset = (page - 1) * limit;

  const [data, [{ total }]] = await Promise.all([
    db.select({
      id: consultantProfiles.id,
      userId: consultantProfiles.userId,
      userName: users.name,
      userEmail: users.email,
      userRole: users.role,
      isActive: users.isActive,
      hourlyRate: consultantProfiles.hourlyRate,
      contractType: consultantProfiles.contractType,
      allowOverlappingEntries: consultantProfiles.allowOverlappingEntries,
      createdAt: consultantProfiles.createdAt,
      updatedAt: consultantProfiles.updatedAt,
    })
      .from(consultantProfiles)
      .innerJoin(users, eq(consultantProfiles.userId, users.id))
      .orderBy(desc(consultantProfiles.createdAt))
      .limit(limit)
      .offset(offset),
    db.select({ total: drizzleCount() }).from(consultantProfiles),
  ]);

  return { data, meta: buildMeta(total, { page, limit }) };
}

export async function getConsultantByUserId(userId: string) {
  const [profile] = await db.select({
    id: consultantProfiles.id,
    userId: consultantProfiles.userId,
    userName: users.name,
    userEmail: users.email,
    userRole: users.role,
    hourlyRate: consultantProfiles.hourlyRate,
    contractType: consultantProfiles.contractType,
    allowOverlappingEntries: consultantProfiles.allowOverlappingEntries,
    createdAt: consultantProfiles.createdAt,
    updatedAt: consultantProfiles.updatedAt,
  })
    .from(consultantProfiles)
    .innerJoin(users, eq(consultantProfiles.userId, users.id))
    .where(eq(consultantProfiles.userId, userId))
    .limit(1);

  if (!profile) throw appError(CONSULTANT.NOT_FOUND, 404);
  return profile;
}

export async function createConsultant(data: { userId: string; hourlyRate: number; contractType: string; allowOverlappingEntries?: boolean }) {
  const [user] = await db.select({ id: users.id, role: users.role }).from(users).where(eq(users.id, data.userId)).limit(1);
  if (!user) throw appError(CONSULTANT.USER_NOT_FOUND, 404);

  const [existing] = await db.select({ id: consultantProfiles.id })
    .from(consultantProfiles)
    .where(eq(consultantProfiles.userId, data.userId))
    .limit(1);
  if (existing) throw appError(CONSULTANT.ALREADY_EXISTS, 409);

  return db.transaction(async (tx) => {
    const [profile] = await tx.insert(consultantProfiles).values({
      userId: data.userId,
      hourlyRate: String(data.hourlyRate),
      contractType: data.contractType as 'clt' | 'pj' | 'horista',
      allowOverlappingEntries: data.allowOverlappingEntries ?? false,
    }).returning();

    // Update role to 'consultor' if currently 'client' (gestor mantém seu role)
    if (user.role === 'client') {
      await tx.update(users)
        .set({ role: 'consultor', updatedAt: new Date() })
        .where(eq(users.id, data.userId));
    }
    // gestor e super_admin mantêm seus roles originais

    return profile;
  });
}

export async function updateConsultant(userId: string, data: Partial<{ hourlyRate: number; contractType: string; allowOverlappingEntries: boolean }>) {
  const [existing] = await db.select({ id: consultantProfiles.id })
    .from(consultantProfiles)
    .where(eq(consultantProfiles.userId, userId))
    .limit(1);
  if (!existing) throw appError(CONSULTANT.NOT_FOUND, 404);

  const updateData: Record<string, unknown> = { updatedAt: new Date() };
  if (data.hourlyRate !== undefined) updateData.hourlyRate = String(data.hourlyRate);
  if (data.contractType !== undefined) updateData.contractType = data.contractType;
  if (data.allowOverlappingEntries !== undefined) updateData.allowOverlappingEntries = data.allowOverlappingEntries;

  const [updated] = await db.update(consultantProfiles)
    .set(updateData)
    .where(eq(consultantProfiles.userId, userId))
    .returning();

  return updated;
}

type UserRole = 'super_admin' | 'gestor' | 'consultor' | 'client';

export async function listConsultantsByScope(userId: string, userRole: string, filterRole?: string) {
  const roleCondition = filterRole ? eq(users.role, filterRole as UserRole) : undefined;

  if (userRole === 'super_admin') {
    return db.select({
      id: users.id,
      name: users.name,
      isActive: users.isActive,
    })
      .from(users)
      .innerJoin(consultantProfiles, eq(consultantProfiles.userId, users.id))
      .where(roleCondition)
      .orderBy(users.name);
  }

  if (userRole === 'gestor' || userRole === 'consultor') {
    const userProjects = await db.select({ projectId: projectAllocations.projectId })
      .from(projectAllocations)
      .where(eq(projectAllocations.userId, userId));

    const projectIds = userProjects.map(p => p.projectId);
    if (projectIds.length === 0) return [];

    const conditions = [inArray(projectAllocations.projectId, projectIds)];
    if (roleCondition) conditions.push(roleCondition);

    return db.selectDistinct({
      id: users.id,
      name: users.name,
      isActive: users.isActive,
    })
      .from(users)
      .innerJoin(consultantProfiles, eq(consultantProfiles.userId, users.id))
      .innerJoin(projectAllocations, eq(projectAllocations.userId, users.id))
      .where(and(...conditions))
      .orderBy(users.name);
  }

  return [];
}

export async function listConsultantProjects(userId: string) {
  return db.select({
    allocationId: projectAllocations.id,
    projectId: projects.id,
    projectName: projects.name,
    clientName: clients.companyName,
    status: projects.status,
    billingRate: projects.billingRate,
  })
    .from(projectAllocations)
    .innerJoin(projects, eq(projectAllocations.projectId, projects.id))
    .leftJoin(clients, eq(projects.clientId, clients.id))
    .where(and(eq(projectAllocations.userId, userId), eq(projects.isActive, true), ne(projects.status, 'finished')));
}
