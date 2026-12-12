import bcrypt from 'bcrypt';
import { db } from './index';
import { users, platformSettings, expenseCategoryTemplates, reports, companyInfo, bankAccounts } from './schema';
import { eq } from 'drizzle-orm';
import { logger } from '../utils/logger';

const SUPER_ADMIN_EMAIL = process.env.SUPER_ADMIN_EMAIL || 'admin@template.com';
const SUPER_ADMIN_PASSWORD = process.env.SUPER_ADMIN_PASSWORD || 'Admin@123456';
const SUPER_ADMIN_NAME = process.env.SUPER_ADMIN_NAME || 'Super Admin';

async function seed() {
  logger.info('Seeding database');

  const existing = await db.query.users.findFirst({
    where: eq(users.email, SUPER_ADMIN_EMAIL),
  });

  if (existing) {
    logger.info({ email: SUPER_ADMIN_EMAIL }, 'Super admin already exists');
  } else {
    const passwordHash = await bcrypt.hash(SUPER_ADMIN_PASSWORD, 12);

    const [superAdmin] = await db.insert(users).values({
      email: SUPER_ADMIN_EMAIL,
      passwordHash,
      name: SUPER_ADMIN_NAME,
      role: 'super_admin',
      isActive: true,
    }).returning();

    logger.info({ id: superAdmin.id, email: superAdmin.email, name: superAdmin.name, role: superAdmin.role }, 'Super admin created');
  }

  // Seed platform settings
  await db.insert(platformSettings).values([
    { key: 'app_name', value: 'Template Base' },
    { key: 'app_description', value: 'Template Base Application' },
    { key: 'password_reset_expiry_minutes', value: '60' },
    { key: 'allow_self_registration', value: 'false' },
    { key: 'must_change_password_on_create', value: 'true' },
    { key: 'login_history_retention_days', value: '90' },
    { key: 'max_upload_size_mb', value: '5' },
    { key: 'allowed_file_types', value: 'image/jpeg,image/png,image/webp,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv' },
  ]).onConflictDoNothing();
  logger.info('Platform settings seeded');

  // Seed expense categories
  const defaultExpenseCategories = [
    { name: 'Alimentação', defaultMaxAmount: '80.00', requiresReceipt: true },
    { name: 'Transporte', defaultMaxAmount: '100.00', requiresReceipt: true },
    { name: 'Hospedagem', defaultMaxAmount: '400.00', requiresReceipt: true },
    { name: 'Passagem Aérea', defaultMaxAmount: '2000.00', requiresReceipt: true },
    { name: 'Material de Escritório', defaultMaxAmount: '200.00', requiresReceipt: true },
    { name: 'Estacionamento', defaultMaxAmount: '50.00', requiresReceipt: false },
    { name: 'Combustível', defaultMaxAmount: '150.00', requiresReceipt: true },
    { name: 'Outros', defaultMaxAmount: '100.00', requiresReceipt: true },
  ];

  for (const cat of defaultExpenseCategories) {
    await db.insert(expenseCategoryTemplates).values(cat).onConflictDoNothing();
  }
  logger.info('Expense categories seeded');

  // Seed reports
  await db.insert(reports).values({
    name: 'Relatório de Despesas',
    slug: 'expenses',
    description: 'Relatório detalhado de despesas por projeto, semana e consultor.',
    isActive: true,
  }).onConflictDoNothing();
  logger.info('Reports seeded');

  // Seed company info
  const existingCompany = await db.query.companyInfo.findFirst();
  if (!existingCompany) {
    const admin = await db.query.users.findFirst({
      where: eq(users.role, 'super_admin'),
    });
    if (admin) {
      await db.insert(companyInfo).values({
        companyName: 'CLOUP ONE SOLUTIONS LTDA',
        cnpj: '51.839.474/0001-62',
        address: 'Av. Joao Sacavem, 571 - Sala 909',
        zipCode: '88.371-438',
        cityState: 'Centro - Navegantes - Santa Catarina',
        phone: '47 99119-0089',
        email: 'financeiro@cloupone.com.br',
        updatedBy: admin.id,
      }).onConflictDoNothing();
      logger.info('Company info seeded');

      // Seed default bank account
      await db.insert(bankAccounts).values({
        label: 'NuBank Principal',
        holderName: 'Cloup One Solutions',
        bankName: '0260 - Nu Pagamentos S.A.',
        agency: '0001',
        accountNumber: '68956849-1',
        accountType: 'corrente',
        isActive: true,
        updatedBy: admin.id,
      }).onConflictDoNothing();
      logger.info('Bank account seeded');
    }
  }

  process.exit(0);
}

seed().catch((err) => {
  logger.fatal({ err }, 'Seed failed');
  process.exit(1);
});
