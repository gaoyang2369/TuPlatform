import { clearInterruptedUploads } from "./utils/profile-files"

App({ onLaunch: clearInterruptedUploads })
