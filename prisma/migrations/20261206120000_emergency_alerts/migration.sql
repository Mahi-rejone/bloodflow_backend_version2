-- CreateEnum
CREATE TYPE "EmergencyAlertStatus" AS ENUM ('SENT', 'ACCEPTED', 'DECLINED');

-- AlterTable
ALTER TABLE "BloodRequests" ADD COLUMN     "alertRing" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "isEmergency" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lastRingAt" TIMESTAMP(3),
ADD COLUMN     "latitude" DOUBLE PRECISION,
ADD COLUMN     "longitude" DOUBLE PRECISION;

-- AlterTable
ALTER TABLE "Users" ADD COLUMN     "emergencyAlertsEnabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "DonorLocations" (
    "userId" TEXT NOT NULL,
    "latitude" DOUBLE PRECISION NOT NULL,
    "longitude" DOUBLE PRECISION NOT NULL,
    "accuracy" DOUBLE PRECISION,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DonorLocations_pkey" PRIMARY KEY ("userId")
);

-- CreateTable
CREATE TABLE "DeviceTokens" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "platform" TEXT NOT NULL DEFAULT 'android',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeviceTokens_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmergencyAlerts" (
    "id" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "donorId" TEXT NOT NULL,
    "ring" INTEGER NOT NULL,
    "distanceKm" DOUBLE PRECISION NOT NULL,
    "status" "EmergencyAlertStatus" NOT NULL DEFAULT 'SENT',
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondedAt" TIMESTAMP(3),

    CONSTRAINT "EmergencyAlerts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DeviceTokens_token_key" ON "DeviceTokens"("token");

-- CreateIndex
CREATE INDEX "DeviceTokens_userId_idx" ON "DeviceTokens"("userId");

-- CreateIndex
CREATE INDEX "EmergencyAlerts_requestId_idx" ON "EmergencyAlerts"("requestId");

-- CreateIndex
CREATE INDEX "EmergencyAlerts_donorId_idx" ON "EmergencyAlerts"("donorId");

-- CreateIndex
CREATE UNIQUE INDEX "EmergencyAlerts_requestId_donorId_key" ON "EmergencyAlerts"("requestId", "donorId");

-- AddForeignKey
ALTER TABLE "DonorLocations" ADD CONSTRAINT "DonorLocations_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DeviceTokens" ADD CONSTRAINT "DeviceTokens_userId_fkey" FOREIGN KEY ("userId") REFERENCES "Users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmergencyAlerts" ADD CONSTRAINT "EmergencyAlerts_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "BloodRequests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EmergencyAlerts" ADD CONSTRAINT "EmergencyAlerts_donorId_fkey" FOREIGN KEY ("donorId") REFERENCES "Users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
