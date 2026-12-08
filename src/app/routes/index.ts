import { Router } from "express";
import { userRoute } from "../modules/user/user.route.js";
import { authRoute } from "../modules/auth/auth.route.js";
import { bloodRequestRoute } from "../modules/blood/blood.route.js";
import { blogRoute } from "../modules/blog/blog.route.js";
import { eventRoute } from "../modules/event/event.route.js";
import { notificationRoute } from "../modules/notification/notification.route.js";
import { contactRoute } from "../modules/contact/contact.route.js";
import { donationRoute } from "../modules/donation/donation.route.js";
import { emergencyRoute } from "../modules/emergency/emergency.route.js";
import { statsRoute } from "../modules/stats/stats.route.js";

const router = Router();
const moduleRoute = [
  {
    path: "/user",
    route: userRoute,
  },
  {
    path: "/auth",
    route: authRoute,
  },
  {
    path: "/blood",
    route: bloodRequestRoute,
  },
  {
    path: "/blog",
    route: blogRoute,
  },
  {
    path: "/event",
    route: eventRoute,
  },
  { 
    path: "/notification",
    route: notificationRoute 
  },
  {
    path: "/contact",
    route: contactRoute
  },
  {
    path: "/donations",
    route: donationRoute
  },
  {
    path: "/emergency",
    route: emergencyRoute
  },
  {
    path: "/stats",
    route: statsRoute
  }
  
];

moduleRoute.forEach((routeData) => router.use(routeData.path, routeData.route));

export default router;
