-- AlterTable: district notices have no distance and may be non-urgent
ALTER TABLE "EmergencyAlerts" ALTER COLUMN "distanceKm" DROP NOT NULL;
ALTER TABLE "EmergencyAlerts" ADD COLUMN "urgent" BOOLEAN NOT NULL DEFAULT true;
