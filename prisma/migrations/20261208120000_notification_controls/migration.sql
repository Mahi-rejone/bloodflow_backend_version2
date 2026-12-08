-- AlterEnum
ALTER TYPE "EmergencyAlertStatus" ADD VALUE 'EXPIRED';

-- AlterTable: donor notification controls
ALTER TABLE "Users" ADD COLUMN     "alertsPausedUntil" TIMESTAMP(3),
ADD COLUMN     "notificationsEnabled" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable: when a push was actually sent
ALTER TABLE "EmergencyAlerts" ADD COLUMN     "pushedAt" TIMESTAMP(3);

-- Alerts that already exist were pushed (or had nobody to push to) at send
-- time. Without this, the scheduler would send them a second time.
UPDATE "EmergencyAlerts" SET "pushedAt" = "sentAt";

-- AlterTable: real confirmation time, for the dashboard
ALTER TABLE "BloodDonationHistory" ADD COLUMN     "confirmedAt" TIMESTAMP(3);
