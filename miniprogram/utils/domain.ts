export type Identity = "REQUESTER" | "TUTOR";
export interface Me {
  id: string; avatar_url: string | null; account: string; email: string; emailVerified: boolean;
  businessIdentity: Identity | null; operatorGranted: boolean; profileVersion: number;
}
export interface TeachingCase { student_grade: string; focus: string; outcome: string }
export interface ResumeFields {
  schoolName: string; collegeMajor: string; gradeLevel: string; yearsExp: string;
  teachGrades: string[]; teachSubjects: string[]; teachingStyleTags: string[];
  casesJson: TeachingCase[]; trialPolicy: string;
}
export interface Teacher extends Partial<ResumeFields> {
  is_school_verified?: boolean; is_skill_verified?: boolean;
  resumePdfUrl?: string | null; resumePdfName?: string | null;
  categoryCodes: string[]; serviceModes: string[]; areaCodes: string[];
  introduction: string; priceMin: string | null; priceMax: string | null;
  availabilityText: string; public: boolean; version: number;
}
export interface Profile { avatar_url: string | null; displayName: string; version: number; teacher: Teacher | null }
export interface ProfileOptions { categoryCodes: string[]; serviceModes: string[]; areaCodes: string[] }

export const categoryNames: Record<string,string> = { DRAWING:"绘画",DANCE:"舞蹈",OTHER_SKILL:"其他课外技能",EXTRACURRICULAR_STUDY:"课外学习" };
export const areaNames: Record<string,string> = { PS_PINGSHAN:"坪山",PS_KENGZI:"坑梓",PS_LONGTIAN:"龙田",PS_SHIJING:"石井",PS_MALUAN:"马峦",PS_BILING:"碧岭" };
export const stageNames: Record<string,string> = { PRIMARY:"小学",JUNIOR:"初中",SENIOR:"高中",ADULT:"成年",OTHER:"其他" };
export const modeNames: Record<string,string> = { ONLINE:"线上",OFFLINE:"线下" };
export const statusNames: Record<string,string> = { DRAFT:"草稿",PENDING_REVIEW:"待审核",REJECTED:"已驳回",OPEN:"招募中",EXPIRED:"已到期",APPROVED:"已通过" };
export const declarationNames: Record<string,string> = { SELF_ADULT:"我为已满18岁的本人发布本条需求。",GUARDIAN_OF_MINOR:"我作为监护人为未成年人发布本条需求。" };
export const weekdayNames=["周一","周二","周三","周四","周五","周六","周日"];
export function minuteText(value:number) { return `${Math.floor(value/60)}`.padStart(2,"0")+":"+`${value%60}`.padStart(2,"0"); }
export interface SubmissionSnapshot { id:string; fields:Record<string,unknown>; publisherDisplayName:string; publisherDeclaration:string; declarationVersion:string; submittedAt:string; reviewFeedback:string|null }
export interface SavedRequest { id:string; status:string; version:number; fields:Record<string,unknown>; lastSavedAt:string; retentionReminder:boolean; latestSubmission:SubmissionSnapshot|null }

export type PublicRequest=Record<string,unknown>&{id:string;submissionId:string;title:string;publisherDisplayName:string;completed_match_count?:number;parent_top_tags?:string[]};
export type PublicTeacher=Omit<Teacher,"public"|"version">&{id:string;profileVersion:number;avatar_url?:string|null;displayName:string;review_count?:number;avg_rating?:number|null};
export interface Match {
  id:string;requestId:string|null;version:number;roundId:string;state:"WAITING"|"MUTUAL"|"REJECTED"|"WITHDRAWN"|"in_cooperation"|"completed"|"closed_no_deal";
  contactsExchanged:boolean;cooperationRequestedBy:string|null;completionRequestedBy:string|null;
  completedAt:string|null;reviewDeadlineAt:string|null;reviewEligible:boolean;
  ownReviewSubmitted:boolean;reviewsPublished:boolean;hasPastReviews:boolean;
  avatar_url:string|null;
  initiatorRole:string;myRole:string;waitingForMe:boolean;requestExpired:boolean;teacherPublic:boolean;
  canAccept:boolean;canReject:boolean;canWithdraw:boolean;canInitiateAgain:boolean;
  submissionSnapshot:Record<string,unknown>&{title:string;publisherDisplayName:string;introduction?:string};teacherSnapshot:PublicTeacher;submissionChanged:boolean;teacherProfileChanged:boolean;
}
