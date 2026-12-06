import {Router} from "express";
import {getLibrarySummary, getTimeCapsule, getEraHistory, getWeeklyEraHistory} from "../controllers/statsController.js";

const router = Router();

router.get('/', getLibrarySummary);
router.get('/time-capsule', getTimeCapsule);
router.get('/time-capsule/history', getEraHistory);
router.get('/time-capsule/weekly', getWeeklyEraHistory);

export default router;