import { prisma } from "../../database/prisma.js";
import { sendPush, type PushMessage } from "../../lib/firebase/fcm.js";
import { bloodGroupLabel } from "./emergency.constants.js";

/**
 * A request no longer needs donors (every unit is pledged, or it is fulfilled).
 * Alerts nobody has answered are closed, and donors who were pushed about it
 * are told, so nobody travels to the hospital for nothing.
 *
 * `exceptDonorId`: the donor whose acceptance caused this, who must not be
 * told that "the request is covered" right after they accepted it.
 * Never throws: it runs after the main action has already succeeded.
 */
export const withdrawOpenAlerts = async (
  requestId: string,
  reason: "COVERED" | "FULFILLED",
  exceptDonorId?: string,
) => {
  try {
    const request = await prisma.bloodRequest.findUnique({
      where: { id: requestId },
      select: { id: true, requesterId: true, hospital: true, bloodGroup: true },
    });
    if (!request) return { closed: 0 };

    const open = await prisma.emergencyAlert.findMany({
      where: {
        requestId,
        status: "SENT",
        ...(exceptDonorId ? { donorId: { not: exceptDonorId } } : {}),
      },
      select: { id: true, donorId: true, pushedAt: true },
    });
    if (open.length === 0) return { closed: 0 };

    await prisma.emergencyAlert.updateMany({
      where: { id: { in: open.map((a) => a.id) } },
      data: { status: "EXPIRED", respondedAt: new Date() },
    });

    // Only donors who were actually pushed hear about the change.
    const told = open.filter((a) => a.pushedAt !== null).map((a) => a.donorId);
    if (told.length === 0) return { closed: open.length };

    const label = bloodGroupLabel(request.bloodGroup);
    const text =
      reason === "FULFILLED"
        ? `Update: the ${label} blood request at ${request.hospital} has been fulfilled. Thank you, no need to travel.`
        : `Update: all units for the ${label} blood request at ${request.hospital} have been pledged. Thank you, no need to travel.`;

    await prisma.notification.createMany({
      data: told.map((donorId) => ({
        message: text,
        createdById: request.requesterId,
        sendToId: donorId,
        status: "SPECIFIC" as const,
        link: `/emergency/${requestId}`,
      })),
    });

    const tokens = await prisma.deviceToken.findMany({
      where: { userId: { in: told } },
      select: { token: true },
    });
    const messages: PushMessage[] = tokens.map((t) => ({
      token: t.token,
      title: "Blood request closed",
      body: text,
      urgent: false,
      data: {
        type: "REQUEST_CLOSED",
        requestId,
        link: `/emergency/${requestId}`,
      },
    }));
    const result = await sendPush(messages);
    if (result.invalidTokens.length > 0) {
      await prisma.deviceToken.deleteMany({
        where: { token: { in: result.invalidTokens } },
      });
    }
    return { closed: open.length };
  } catch (err) {
    console.error("[emergency] withdraw failed:", err);
    return { closed: 0 };
  }
};
