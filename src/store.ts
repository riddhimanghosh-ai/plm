/* ==========================================================================
   State — one database, persisted to the browser, every write logged on the
   record it changed. Optimistic and local: what you type is what the next
   screen reads, immediately.
   ========================================================================== */

import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { MarketingDetails, TransferNote, SuppliedBy, PoApproval, ApproverRole, PoDoc, TechPackKey, RequirementPack, CostReply, QcPoint, CutRatioTrigger, PoInvoice, EwayBill, FactoryBuy, FactoryCompliance, FabricBy, MailDraft, PrepStep, PrepEvent, VendorKind, Fabric, ConceptDesign, SourcingMode, ResolutionStep, StockWriteOff, Grn, Attachment, AttachmentKind, Concept, ConceptFabricOption, OptionRequest, OrderSpec, OrderMeasurements, PatternFlags, SheetOptionKey, MeasureKey, Db, RoleId, ProductionOrder, GarmentCategory, FabricQuote, Milestone, Escalation, RtwOption, BomLine, Costing, ThreadKind, ReturnCase, CustomerOrder, StockRequest, Launch, LaunchPiece, CustomerOrderStage, ExtraFabricRequest, OrderTag, SampleRound, QcAudit, Vendor, TrackerConfig, PlanningReview, LaunchDeskStep, LaunchCodeDetails, SampleStage } from './domain/types';
import { SEED } from './domain/seed';
import { putFile, deleteFile, clearFiles } from './domain/files';
import { bomQtyOf, fmtDate, prepOf, trimCoverageOf, storeInboundOf, sheetEditMode, factoryLoadOf, type StoreInboundKind, buildMilestones, applyTrackerConfig, daysBetween, addDays, iso, TODAY, defaultBom, defaultCosting, parseMentions, defaultLaunchPieces, consumptionFor, defaultMaterials, mintBespokeCode } from './domain/engines';
const SAMPLE_STAGES: SampleStage[] = ['prototype', 'sample', 'trial'];
const STAGE_NAME: Record<SampleStage, string> = { prototype: 'Prototype', sample: 'Sampling cycle', trial: 'Trial cycle' };
import { BOM_MULTI_OPTIONS, RTW_ONLY } from './domain/edition';
import { poDraftOf, EMPTY_PACK, packReadyOf, costQueryMail, poMailOf, invoiceMailOf, deliveryLocationOf, poTotalsOf, supplyLinesOf, approvalOf, poEditOf, bomOpenOf, transfersOf, untransferredOf, transferMailOf, suppliedByOf, materialMailTo, nextSupplyInvoiceNo } from './domain/rtwPack';
import { CONSUMPTION_DEFAULT, PEOPLE, MERCHANDISERS, QC_POINTS, FABRIC_BY_LABEL, ORDER_STAGE_NEXT, METRES_PER_SHIRT, STORES, SHEET_LABEL, MILESTONES, MILESTONE_OWNER, PRE_PRODUCTION, SHIRT_PRESETS, defaultSpec, defaultMeasurements, defaultPattern } from './domain/reference';

/* `undoAt` is the depth of the stack this toast was raised at: its Undo button
   may only revert its own change, never a later one that landed on top. */
interface Toast { id: number; text: string; tone: 'ok' | 'warn'; undo?: boolean; undoAt?: number }
/* One step back. Every write goes through touch(), so the snapshot before it is
   the only thing undo needs — people trust a system that can forget. */
interface UndoStep { db: Db; label: string }

export type HemLegStep = 'inwardAtWarehouse' | 'atUnit' | 'hemmed' | 'backAtWarehouse' | 'dispatched' | 'delivered';
export type PunchInput = Pick<CustomerOrder, 'kind' | 'customer' | 'styleName' | 'fabricId' | 'designId' | 'optionId' | 'fit' | 'size' | 'hemLength' | 'qty' | 'remarks' | 'promisedOn' | 'fitProfile' | 'measuredBy' | 'trial' | 'express' | 'factoryComment' | 'logisticComment' | 'soldDisplay'> & { tag?: OrderTag; spec?: OrderSpec; measurements?: OrderMeasurements; pattern?: PatternFlags; billNo?: string | null; _idSuffix?: string };

export interface AppState {
  db: Db;
  role: RoleId;
  factoryId: string;          // which factory a merchandiser is standing in
  /* Prototype walkthrough: every screen and every button reachable whoever you
     are signed in as. The line that used to say "not your role" still says
     whose step it is — it just no longer stops you. */
  demoAll: boolean;
  setDemoAll(v: boolean): void;
  /* 18 Nov 2026: the portal you are in decides who you act as: in Sourcing you are sourcing, in Category you are design.
     The signed-in name is only shown. null = no portal (use the signed-in role). */
  portalRole: RoleId | null;
  setPortalRole(r: RoleId | null): void;
  personId: string;
  storeId: string;
  toasts: Toast[];
  undoStack: UndoStep[];
  undo(): void;
  /* a filter combination someone opens every morning, kept by name */
  views: { id: string; name: string; href: string }[];
  saveView(name: string, href: string): void;
  deleteView(id: string): void;
  settings: { ppFreezeHours: number; quiet?: boolean };   // quiet = pilot mode: no ledes, no ⓘ, no guidance notes, no worked-example strips
  setQuiet(on: boolean): void;
  setFreezeHours(h: number): void;
  setRole(r: RoleId): void;
  setPerson(id: string): void;
  setStore(id: string): void;
  setFactory(id: string): void;
  logFactoryOutput(factoryId: string, date: string, pieces: number, note: string): void;
  markFactoryRead(orderIds: string[]): void;
  toast(text: string, tone?: Toast['tone'], undo?: boolean): void;
  undoTo(depth: number): void;
  reset(): void;

  /* planning & design */
  createRequirement(input: Omit<ProductionOrder, 'id' | 'poNo' | 'quotes' | 'vendorId' | 'poDate' | 'finalFob' | 'costingClosure' | 'merchant' | 'jobCardNo' | 'fabricReady' | 'trimsReady' | 'milestones' | 'cutQty' | 'deliveredQty' | 'rejectedQty' | 'receipts' | 'split' | 'status' | 'activity' | 'bom' | 'costing' | 'sampleVendorId' | 'samples' | 'materials' | 'qcAudits' | 'shipheroName' | 'vendorFabricCode' | 'enigmaCode' | 'fabricBlocked' | 'fabricQuotes' | 'fabricVendorId' | 'fabricMetres' | 'sourcing'> & { bom?: BomLine[] }): string;
  updateRequirement(id: string, patch: Partial<Pick<ProductionOrder, 'orderQty' | 'sizeBreakup' | 'targetInhouse' | 'targetCost' | 'rateOfSale' | 'fabricNominated' | 'remarks' | 'fabricBrief' | 'semiStitched' | 'deliverTo'>>): void;
  handToSourcing(id: string): void;
  updateBom(id: string, bom: BomLine[]): void;
  /* RTW before sourcing: the prototype on a stand-in cloth, the shortlist, the tech pack */
  logProto(orderId: string, standIn: string): void;
  reviewProto(orderId: string, round: number, comments: SampleRound['comments'], decision: 'resubmit' | 'approved'): void;
  skipProto(orderId: string, reason: string): void;
  updateShortlist(orderId: string, list: NonNullable<ProductionOrder['fabricShortlist']>): void;
  pickFromShortlist(orderId: string, shortlistId: string, why: string): void;
  markMaterialsCovered(orderId: string): void;
  /* launches */
  createLaunch(input: Pick<Launch, 'optionId' | 'styleName' | 'dropMonth' | 'orderId' | 'expectedAtHo' | 'launchOn' | 'hero' | 'keyPointers'>): string;
  updateLaunch(id: string, patch: Partial<Pick<Launch, 'receivedAtHo' | 'marketingName' | 'marketingBriefOn' | 'launchOn' | 'launchedOn' | 'hero' | 'keyPointers' | 'expectedAtHo'>>): void;
  allocateLaunch(id: string, pieces: LaunchPiece[] | 'default'): void;
  launchDesk(id: string, step: LaunchDeskStep): void;
  pushLaunchCodeToEnigma(id: string, code: string): void;   // a code minted before the Enigma step existed   // the desk after the codes, ticked step by step
  mintLaunchDesignCode(id: string, d?: Partial<LaunchCodeDetails>): void;   // design, once the goods are received; call again for every further code the style sells under
  updateLaunchCode(id: string, code: string, patch: Partial<LaunchCodeDetails>): void;   // details change whenever design likes; the code never does
  dispatchLaunch(id: string, storeId: string | 'all'): void;
  receiveLaunch(id: string, storeId: string): void;
  decideOption(optionId: string, decision: 'promote-to-core' | 'liquidate' | 'reorder' | 'reintroduce' | 'make-inactive', note: string, qty?: number): void;
  /* RTW planning review (8 Oct 2026): a planning decision per option, kept with every assumption */
  startPlanningReview(input: Omit<PlanningReview, 'id' | 'on' | 'by' | 'status' | 'approvedQty' | 'approvedRatio' | 'approvedOn' | 'approvedBy' | 'requirementId' | 'constraintNote' | 'displayExtra' | 'moq'>): string;
  updatePlanningReview(id: string, patch: Partial<PlanningReview>): void;
  approvePlanningReview(id: string, approvedQty: number, approvedRatio: { size: string; qty: number }[], constraintNote: string): void;
  sendPlanningReviewToDesign(id: string, category: GarmentCategory, subCategory: string, targetCost: number): string | null;
  setPlanningCount(key: string, needToOrder: number | null, note: string): void;
  logLostSale(optionId: string, size: string, storeId: string, note: string): void;   // RetailOS capture, shown here for demonstration   // the Recce summary's "Need to order - Adjusted", the planner's call

  /* option requests — a category and a number, slot by slot */
  createOptionRequest(i: { category: OptionRequest['category']; brief: string; liveBy: string | null; targetCost: number | null; optionCount: number; notes: string[]; bom: BomLine[] }): string;
  updateRequestBom(id: string, bom: BomLine[]): void;
  updateOptionAsk(requestId: string, optionId: string, ask: NonNullable<import('./domain/types').RequestOption['ask']>, note: string): void;                                       // design
  addRequestOffer(id: string, optionId: string, o: Omit<ConceptFabricOption, 'id' | 'selected'>): void;   // sourcing — one live vendor per slot
  updateRequestOffer(id: string, optionId: string, offerId: string, patch: Partial<ConceptFabricOption>): void;   // sourcing edits the vendor's fields
  removeRequestOffer(id: string, optionId: string, offerId: string): void;                 // sourcing, before sending
  sendOptionToDesign(id: string, optionId: string): void;                                  // sourcing
  closeOption(id: string, optionId: string, reason: string): void;                         // design: not going ahead with this slot
  reopenOption(id: string, optionId: string): void;                                        // design: changed my mind
  rejectRequestOffer(id: string, optionId: string, offerId: string, reason: string): void; // design: not this mill
  askOptionExtension(id: string, optionId: string, offerId: string | null, note: string): void;   // design
  extendRequestOffer(id: string, optionId: string, offerId: string, until: string): void;  // sourcing
  sendOptionBack(id: string, optionId: string): void;                                      // sourcing: holds extended
  acceptOfferAndRaisePo(id: string, optionId: string, offerId: string, metres: number, rationale: string): void;   // design: one click, fabric on the master + PO

  /* sourcing ↔ design — the fabric handoff */
  addFabricQuote(orderId: string, q: Omit<FabricQuote, 'id' | 'selected' | 'extendedOn'>): void;
  removeFabricQuote(orderId: string, quoteId: string): void;
  submitToDesign(orderId: string): void;                       // sourcing: the options are ready, design's turn
  askExtension(orderId: string, note: string, quoteId?: string): void;   // design: cannot decide before the holds lapse
  extendQuote(orderId: string, quoteId: string, until: string): void;   // sourcing: went back to the mill, new hold
  sendBackToDesign(orderId: string): void;                     // sourcing: holds extended, design's turn again
  chooseFabricVendor(orderId: string, quoteId: string, rationale: string): void;   // design picks
  rejectFabricQuote(orderId: string, quoteId: string, reason: string): void;       // design: not this mill
  unchooseFabricVendor(orderId: string): void;                                    // design: change my mind, before the PO
  raiseOrderFabricPo(orderId: string, metres?: number | null): void;   // metres: what design typed over the computed need, if anything                   // design: raise the fabric PO; sourcing then gets the cloth in
  acceptQuoteAndRaisePo(orderId: string, quoteId: string, rationale: string, metres?: number | null): void;   // design's one click: this vendor, and the PO
  updateFabricQuote(orderId: string, quoteId: string, patch: Partial<FabricQuote>): void;
  allocateFactory(orderId: string, factoryId: string, rationale: string): void;
  /* the RTW loop: production proposes, design decides, design raises the PO, sourcing supplies, the factory confirms */
  proposeFactory(orderId: string, vendorId: string, quotedCost: number, estimatedInhouse: string, note: string): void;
  decideFactory(orderId: string, proposalId: string, accepted: boolean, comment: string): void;
  raiseFactoryPo(orderId: string): void;
  saveFabricDetails(orderId: string, d: { fabricVendorId: string | null; vendorFabricCode: string | null; enigmaCode: string | null; cpm: number | null; fabricBlocked: number | null; consumption: number | null }): void;
  markFabricBought(orderId: string): void;
  markFabricSent(orderId: string, metres: number | null): void;
  confirmFabricReceipt(orderId: string, metresOk: number, metresDamaged: number, note: string): void;
  askCutRatio(orderId: string, reason: string, kind?: 'ratio' | 'cut-short', proposedBreakup?: { size: string; qty: number }[] | null, trigger?: CutRatioTrigger): void;
  giveCutRatio(orderId: string, breakup: { size: string; qty: number }[]): void;
  sendCutRatio(orderId: string): void;
  /* design changes a ratio it already gave; if production had sent it, it goes again */
  reviseCutRatio(orderId: string, breakup: { size: string; qty: number }[]): void;
  convertBlock(blockId: string): void;
  releaseBlock(blockId: string): void;
  setFabricHold(fabricId: string, hold: boolean): void;
  pauseFabric(fabricId: string, note: string): void;   // design: stop offering it, with a reason
  renameFabric(fabricId: string, newName: string, note: string): void;
  updateFabricInfo(fabricId: string, patch: Partial<Pick<Fabric, 'name' | 'category' | 'productType' | 'vendorCode' | 'composition' | 'widthIn' | 'cpm' | 'onHold' | 'mill' | 'attrs' | 'inventory' | 'thresholdMetres'>>): void;   // Enigma's Edit Fabric Info / Edit Inventory
  adjustFabricStock(fabricId: string, metres: number, reason: string, desc: string, bin: string | null): void;   // a manual inventory adjustment — signed metres, with the reason Enigma asks for   // design: the code stays, the name changes, the old name stays on the record
  resumeFabric(fabricId: string): void;
  reviewCoreStock(fabricId: string, status: 'ok' | 'delayed' | 'out', note: string, backOn: string | null): void;
  raiseFabricPo(fabricId: string, metres: number): void;
  setFabricBucket(fabricId: string, bucket: 'CORE' | 'NON_CORE', note: string): void;
  agreeCoreBlock(fabricId: string, until: string, metresPerMonth: number, via: 'email' | 'whatsapp' | 'call', note: string): void;
  endCoreBlock(fabricId: string): void;
  confirmFabricPo(id: string, expectedOn: string | null, remark: string): void;
  remarkFabricPo(id: string, expectedOn: string | null, remark: string): void;
  receiveFabricPo(id: string): void;
  updateFabricPoReceiving(id: string, metres: number, close: boolean, shrinkPct?: number | null): void;   // washed cloth: the shrinkage is recorded at receiving, once it has been washed   // Enigma's Update Receiving Status: a received quantity, and whether to close the line
  updateCosting(orderId: string, patch: Partial<Costing>): void;

  /* everyone */
  postComment(kind: ThreadKind, subjectId: string, text: string, step: string | null, files?: File[]): void;
  /* a mention is dealt with, not deleted — it stays on the record, greyed */
  resolveMention(commentId: string, resolved: boolean): void;
  /* files on the record */
  attachFiles(kind: AttachmentKind, subjectId: string, label: string, step: string | null, files: File[]): Promise<void>;
  removeAttachment(id: string): void;
  /* concepts — idea to sellable */
  addConcept(i: { id?: string; name: string; kind: Concept['kind']; brief: string; spec: string | null; baseFabricId: string | null; book?: string | null; targetMonth?: string | null; washed?: boolean }): string;
  conceptChooseFabric(id: string, pick: { fabricId: string } | { name: string; vendorId: string; vendorCode: string; cpm: number; composition: string; widthIn: number; book: string }): void;
  /* the same handoff as RTW, on a concept: sourcing brings mills back, design picks */
  conceptAddFabricOption(id: string, o: Omit<ConceptFabricOption, 'id' | 'selected'>): void;
  conceptRemoveFabricOption(id: string, optionId: string): void;                 // sourcing: the mill will not hold — withdraw it, put another
  conceptUpdateFabricOption(id: string, optionId: string, patch: Partial<ConceptFabricOption>): void;
  conceptAcceptAndRaisePo(id: string, optionId: string, metres: number, rationale: string): void;   // design's one click: this vendor, and the PO
  conceptRejectFabricOption(id: string, optionId: string, reason: string): void;
  conceptSendOptionsToDesign(id: string): void;
  conceptChooseFabricOption(id: string, optionId: string, rationale: string): void;
  conceptUnchooseFabric(id: string): void;                                   // design: change my mind, before anything is bought
  conceptAskOptionExtension(id: string, note: string, optionId?: string): void;   // design: the holds run out before I can decide
  conceptExtendOption(id: string, optionId: string, until: string): void;    // sourcing: went back to the mill
  conceptSendOptionsBack(id: string): void;                                  // sourcing: holds extended, design's turn again
  conceptBlockFabric(id: string, metres: number, via: 'email' | 'whatsapp' | 'call'): void;
  priceFabric(fabricId: string, cpm: number, vendorCode: string | null): void;
  conceptRaiseFabricPo(id: string, metres: number): void;
  conceptSendPat(id: string, factoryId: string): void;
  conceptSubmitSample(id: string, gate: Concept['rounds'][number]['gate']): void;
  conceptReviewSample(id: string, round: number, comments: SampleRound['comments'], decision: 'resubmit' | 'approved'): void;
  conceptSendApproval(id: string, text: string): void;
  conceptSetSampling(id: string, choice: 'needed' | 'not-needed'): void;   // design: a round of sampling first, or straight to sourcing
  conceptConfigureEnigma(id: string, e: { template: string; consumptionBase: number; consumptionBuffer: number; options: string[] }): void;
  conceptSetName(id: string, newName: string, mrp: number): void;
  /* one form, filled once: name, MRP, the one design (product code), Enigma's consumption rule, and the sticker, all from the requirement */
  conceptSaveDetails(id: string, d: { name: string; mrp: number; category: 'Formal' | 'Casual'; style: string | null; description: string | null; buzzwords: string | null; composition: string | null; template: string; base: number; buffer: number; cost?: number | null; productType?: string | null; weightGrams?: number | null; region?: string; stockMode?: 'track-quantity' | 'variants'; status?: 'ACTIVE' | 'INACTIVE'; salesChannel?: string | null; media?: string[]; sizeOptionName?: string; sizes?: string[]; variants?: { size: string; price: number | null; discountedPrice: number | null }[] }): void;
  conceptSetMarketing(id: string, blurb: string, channels: string[]): void;
  conceptGoLive(id: string): void;                                            // live in stores
  conceptAddDesign(id: string, d: Pick<ConceptDesign, 'name' | 'category' | 'mrp'> & Partial<Pick<ConceptDesign, 'style' | 'cost' | 'description' | 'buzzwords' | 'productType' | 'weightGrams' | 'region' | 'stockMode' | 'status' | 'salesChannel' | 'discountedPrice' | 'media' | 'sizes' | 'variants'>>): void;   // one more design on this fabric, with its product code
  conceptUpdateDesign(id: string, designId: string, patch: Partial<Omit<ConceptDesign, 'id' | 'code'>>): void;
  conceptDesignFlag(id: string, designId: string, flag: 'enigma' | 'live', on: boolean): void;
  pushDesignToEnigma(id: string, designId: string): void;   // design: create the design row in Enigma from here
  conceptRemoveDesign(id: string, designId: string): void;
  conceptSetEnigmaFlags(id: string, f: { largeCheck: boolean; compositionFamily: string | null }): void;
  conceptSwatch(id: string, step: 'inward' | 'handover' | 'cut' | 'sticker' | 'dispatched' | 'photos' | 'storesTold'): void;
  conceptSwatchPriority(id: string, priority: boolean): void;
  dispatchSwatch(fabricId: string, storeIds: string[], trackingNo: string | null, qty?: Record<string, number>): void;   // the warehouse sends the swatch to one store, or many, with the courier's number
  conceptOnline(id: string, step: 'photos' | 'video' | 'post' | 'live'): void;
  setSourcingMode(orderId: string, mode: SourcingMode, supplierVendorId?: string | null, note?: string): void;
  markFobEmailed(orderId: string): void;

  /* production unit — RTW gates */
  submitSample(orderId: string, vendorId: string | null): void;
  reviewSample(orderId: string, round: number, comments: SampleRound['comments'], decision: 'resubmit' | 'approved'): void;
  receiveMaterial(orderId: string, bomIndex: number, checked: 'ok' | 'fail', receivedQty?: number | null, note?: string): void;
  orderTrims(trimId: string, qty: number): void;
  receiveTrims(trimId: string): void;
  setGrnInvoice(grnId: string, invoiceNo: string): void;
  financeSeenGrn(grnId: string): void;
  issueMaterials(orderId: string): void;
  recordQcAudit(orderId: string, input: Omit<QcAudit, 'at' | 'by'>): void;

  /* production */
  updateExecution(orderId: string, patch: Partial<Pick<ProductionOrder, 'merchant' | 'jobCardNo' | 'fabricReady' | 'trimsReady' | 'finalFob' | 'remarks'>> & { costingClosure?: Partial<ProductionOrder['costingClosure']> }): void;
  setMilestone(orderId: string, key: string, patch: Partial<Pick<Milestone, 'plan' | 'revised' | 'actual' | 'delayReason'>>, move?: { keys: string[]; days: number } | null): void;   // 25 Nov 2026: move = the later steps the merchandiser chose to move, and by how many days; left out, a late actual moves every later step   // a key not yet on the PO is added to its plan
  skipMilestone(orderId: string, key: string, skip: boolean): void;
  /* the chain after 12 Nov 2026 */
  sendForSampling(orderId: string, kind: SampleStage, dueOn: string | null): void;
  skipSampleStage(orderId: string, kind: SampleStage, skip: boolean): void;   // a stage this style does not need   // a new round goes to the factory, with when the sample is due
  logSampleCycle(orderId: string, patch: { dueOn?: string | null; sampledOn?: string | null; trialOn?: string | null; outcome?: 'approved' | 'remarks' | null; remarks?: string | null; cadUpdatedOn?: string | null }): void;   // the open round
  setPoCosts(orderId: string, costs: { logistics: number | null; other: { label: string; amount: number }[] }): void;
  ackPo(orderId: string): void;                                              // the factory has the PO
  approveAllReceived(orderId: string): void;                                 // the factory signs off cloth and trims
  recordQc(orderId: string, result: 'pass' | 'rework' | 'reject', note: string): void;
  shipStep(orderId: string, step: 'awb' | 'picked' | 'shipped' | 'delivered' | 'closed', value?: { awbNo?: string; courier?: string; shippingCost?: number | null }): void;
  closeCogs(orderId: string): void;   // not needed for this PO, or needed after all
  /* 14 Nov 2026: the chain as BSC set it */
  updatePack(orderId: string, patch: { techPack?: Partial<Record<TechPackKey, string>>; techPackFile?: string | null; fabric?: Partial<RequirementPack['fabric']>; trimCard?: string | null; trimLines?: RequirementPack['trimLines']; colours?: string[]; brief?: string | null; clothBy?: FabricBy | null }): void;   // category, and sourcing for its four fabric fields
  sendPack(orderId: string, early?: boolean): void;                                   // category: to Production RTW, only when the five parts are complete
  sendCostQuery(orderId: string, factoryIds: string[], deadline: string, mail?: MailDraft | null, files?: Record<string, string[]> | null): void;   // Nitin: mails the factories, copies the merchandiser; the mail as edited before sending
  replyCostQuery(orderId: string, vendorId: string, reply: Omit<CostReply, 'vendorId' | 'repliedOn'>): void;   // the factory's reply on the form (logged here in the prototype)
  raisePoOnReply(orderId: string, vendorId: string, fabricBy: FabricBy, doc?: PoDoc | null, poNo?: string | null): void;   // Nitin decides the cloth (BSC sends · factory buys from BSC's vendor · factory's own) before the PO; delivery location follows the requirement's semi-stitched flag   // Nitin: the PO on one reply, mailed with the delivery location and the TNA form
  submitTnaPlan(orderId: string, plans?: Record<string, string>): void;    // merchandiser: the planned dates back from the factory
  recordQcCheck(orderId: string, point: QcPoint, result: 'pass' | 'fail' | 'note', remarks: string, aesthetic?: string | null, file?: string | null): void;   // QC: a pass closes the TNA block
  reviseTarget(orderId: string, field: 'targetInhouse' | 'targetCost', to: string | number, why: string): void;   // category, when every factory reply is over target; was → now stays on the record
  /* 17 Nov 2026 */
  askPoApproval(orderId: string, vendorId: string, fabricBy: FabricBy, needs: ApproverRole[], deadline: string, note: string | null, doc: PoDoc): void;
  askCombinedPo(orderIds: string[], vendorId: string, needs: ApproverRole[], deadline: string, note: string | null): void;   // 19 Nov 2026: one PO for several requirements, one approval
  setConsignment(orderId: string, file: string): void;   // the 3PL's consignment report, uploaded by the merchandiser
  bomFromReply(orderId: string, vendorId: string): void;   // the cloth line takes the factory's consumption and wastage
  bomStandards(orderId: string): void;                     // category-wise standard quantities, for the first estimate
  freezeBom(orderId: string): void; reviseBom(orderId: string, why: string): void;
  requestPoEdit(orderId: string, needs: ApproverRole[], reason: string): void;   // Nitin: a raised PO is locked; ask HOD and / or finance for edit access
  grantPoEdit(orderId: string, role: ApproverRole, granted: boolean, comment: string | null): void;   // Nitin: the chosen reply to HOD, finance or both, with an approve-by date
  decidePoApproval(orderId: string, role: ApproverRole, approved: boolean, comment: string | null, rework?: 'cost' | 'mrp' | null): void;
  addPoPayment(orderId: string, p: { on: string; amount: number; ref: string | null; note: string | null }): void;
  addPoPayments(rows: { poNo: string; on: string; amount: number; ref: string | null; note: string | null }[]): number;   // finance's upload across POs; returns how many matched
  removePoPayment(orderId: string, id: string): void;
  addBomOptions(orderId: string, items: { idx: number; opt: { suppliedBy: SuppliedBy; vendor: string | null; rate: number | null; gstPct?: number | null; state?: string | null; code?: string | null; note?: string | null } }[]): void;   // sourcing: vendor options against BOM lines
  removeBomOption(orderId: string, idx: number, optId: string): void;
  pickBomOptions(orderId: string, picks: { idx: number; optId: string }[]): void;   // category picks one option per line
  generateSupplyInvoice(orderId: string): void;
  /* 19 Nov 2026: Desai sends what BSC supplies against the transfer note; the invoice is made for what went and mailed with it */
  sendTransfer(orderId: string, transferId: string, lines: { idx: number; sendQty: number; vendor: string | null; rest: SuppliedBy | null; restVendor: string | null; restRate: number | null; remark: string | null }[], dispatch: string | null): void;
  setBomHsn(orderId: string, idx: number, hsn: string | null): void;   // 26 Nov 2026: the HSN code on a BOM line
  newTransfer(orderId: string): void;
  sendMaterial(orderId: string, transferId: string, idx: number, qty: number, dispatch: string | null, shipmentNo?: string | null): void;
  sendMaterials(orderId: string, items: { transferId: string; idx: number; qty: number }[], shipmentNo: string, dispatch: string | null, mail: { to: string[]; cc: string[]; subject: string; body: string; attachments: string[] }): void;   // 2 Dec 2026: Desai ticks the lines going now, one shipment, one invoice, one mail he can edit   // 26 Nov 2026: Desai sends one material; its invoice is mailed to the factory, merchandiser, production and finance and logged on the PO
  confirmStockCheck(orderId: string, lines: { idx: number; sendQty: number; vendor: string | null; rest: SuppliedBy | null; restVendor: string | null; restRate: number | null; remark: string | null }[]): void;
  /* planning (Charanjeet): the size-wise quantities, planning's half of the requirement */
  savePlanningSizes(orderId: string, sizes: { size: string; qty: number }[]): void;
  /* marketing: the product and marketing details; done = ready for go-live */
  saveMarketing(orderId: string, m: MarketingDetails, done: boolean): void;   // the invoice BSC raises on the factory for the BOM lines BSC sends
  bulkCreateRequirements(rows: { styleName: string; category: GarmentCategory; subCategory: string; colours: string[]; sizeBreakup: { size: string; qty: number }[]; targetCost: number; targetInhouse: string; semiStitched: boolean; fabric: string | null; content: string | null; clothBy: FabricBy }[]): number;
  addPoInvoice(orderId: string, inv: Omit<PoInvoice, 'id' | 'on' | 'by'>): void;   // Nitin: every invoice on the PO, both ways, for reconciliation
  removePoInvoice(orderId: string, id: string): void;
  matchPoInvoice(orderId: string, id: string, on: boolean): void;   // finance: the physical invoice is in and matches
  payPoInvoice(orderId: string, id: string, ref: string | null, receipt: string | null): void;   // finance: paid, with an optional receipt
  confirmReturn(orderId: string, retId: string, receivedQty: number, note: { no: string; amount: number; file: string | null }): void;   // Desai: excess material back, with the debit note
  pickFactory(orderId: string, vendorId: string, why: string | null): void;   // 26 Nov 2026: production (Nitin) selects the factory from the replies; category drafts the PO on it
  logFactoryBuy(orderId: string, idx: number, patch: Partial<FactoryBuy>): void;   // 25 Nov 2026: merchandiser, for the factory: one BOM line it buys · ordered (its PO, due date) and received
  logFactoryCloth(orderId: string, patch: Partial<NonNullable<ProductionOrder['factoryCloth']>>): void;   // merchandiser: the factory's own fabric PO and receipt; logs the TNA's Fabric PO and Fabric ETA
  receivePoFabric(orderId: string, fabricId: string, metres: number, on?: string | null): void;                 // factory counts a colour in
  qcPoFabric(orderId: string, fabricId: string, result: 'passed' | 'failed', note: string): void;             // the factory's own quality check on the cloth
  decidePoFabric(orderId: string, fabricId: string, kind: 'hold' | 'drop', replacementBy?: string | null): void;   // Nitin: hold the colour for a replacement, or drop it (alternative as a separate PO)
  resumePoFabric(orderId: string, fabricId: string, metres: number): void;                                   // replacement received: the colour continues under the same PO
  raiseAlternativeFor(orderId: string, fabricId: string): string | null;                                     // a separate requirement for the dropped colour's alternative
  addToEnigma(orderId: string, p: { code: string; name: string; mrp: number; category: string; fit: string | null; colour: string | null; description: string | null; skus: { size: string; sku: string; qty: number; price?: number | null; salePrice?: number | null }[] }): void;   // category: the style and every size into Enigma, ready to sell
  setEnigmaCopy(orderId: string, copy: NonNullable<NonNullable<ProductionOrder['enigmaProduct']>['copy']>): void;   // AI-drafted product and marketing details, edited and kept
  uploadInvoice(orderId: string, inv: { no: string; amount: number; file: string | null; invoiceOn?: string | null; eway?: EwayBill | null; packingList: { size: string; qty: number }[]; packingFile?: string | null; packedPcs?: number | null }): void;   // a second call after the first is mailed is a part shipment   // merchandiser: uploads the factory's invoice and packing list
  mailInvoice(orderId: string, mail?: MailDraft | null): void;   // merchandiser: one click, PLM mails both to Prince at the warehouse
  sendPoMail(orderId: string, mail?: MailDraft | null): void;   // Nitin: the PO mail to the factory and the merchandiser, edited if needed
  /** production agrees with the factory: part now, balance later — the same PO, split */
  splitDispatch(orderId: string, lots: { qty: number; dispatchOn: string }[], reason: string): void;
  dispatchSplitLot(orderId: string, index: number): void;
  clearSplit(orderId: string): void;
  updateEscalation(id: string, patch: Partial<Pick<Escalation, 'status' | 'recoveryAction' | 'resolutionNotes'>>): void;
  /* the tracker's Config tab: save, and re-plan every open PO's dates that have no actual */
  setTrackerConfig(cfg: Omit<TrackerConfig, 'updatedOn' | 'updatedBy'>, replan: boolean): void;
  notifyMerchant(orderId: string, milestoneKey: string, kind: 'overdue' | 'due'): void;

  /* warehouse */
  receive(orderId: string, input: { cutQty: number; deliveredQty: number; rejectedQty: number }): void;
  receiveLot(orderId: string, input: { qty: number; rejected: number; note: string; balanceExpectedOn: string | null; cutQty?: number; closeShort?: boolean; bySize?: Record<string, number> }): void;
  closeTransfer(id: string): void;
  storeInward(kind: StoreInboundKind, id: string, receivedQty?: number, note?: string): void;   // fewer than sent → a shortfall on the STO, for the warehouse
  resolveShortfall(transferId: string, resolution: 'balance-sent' | 'written-off', note: string): void;
  dispatchFitSample(storeId: string, fit: string, size: string): void;
  markFitSample(id: string, state: 'ok' | 'worn' | 'missing'): void;

  /* store */
  confirmSwatch(id: string): void;
  advanceReturn(id: string): void;
  raiseReturn(input: Pick<ReturnCase, 'styleName' | 'reason' | 'wants' | 'remarks'> & { orderId?: string | null; kind?: 'MTM' | 'RTW' }): string;
  startResolution(id: string, step: ResolutionStep, note: string, where?: 'store' | 'factory' | 'hemming-unit', extra?: { size?: string }): void;   // store: try the next rung; alteration says where; exchange says which size
  redeemCredit(customer: string, amount: number, orderId: string | null, note: string): void;   // store: spend a customer's credit on a bill
  sendReturnToHemming(id: string, destination: 'store' | 'customer'): void;    // store hands the piece to the vehicle for the warehouse → hemming unit
  hemLegStep(id: string, step: HemLegStep): void;                              // warehouse / hemming unit / store: each hop of the round trip, as it happens
  decideResolution(id: string, outcome: 'accepted' | 'not enough', note: string): void;   // store, with the customer
  sendReturnToFactory(id: string, factoryId: string): void;                    // store hands the piece to the vehicle
  factoryReceivedReturn(id: string): void;                                     // production scans it in at the factory
  returnDoneAtFactory(id: string): void;                                       // production: work done, piece on its way back
  moveRefund(id: string): void;                                                // finance: the money has moved
  approveRefund(id: string): void;                                             // HO (owner / planning): a full refund to the bank is approved
  writeOffStock(input: { optionId: string; size: string; qty: number; reason: StockWriteOff['reason']; disposition: StockWriteOff['disposition'] }): void;
  updateReturn(id: string, patch: Partial<Pick<ReturnCase, 'reason' | 'wants' | 'remarks'>>): void;
  punchOrder(input: PunchInput): string;
  punchBill(inputs: PunchInput[]): string[];   // one customer, several pieces, one bill — each piece is punched as its own order
  /* MTM production */
  setOrderTag(id: string, tag: OrderTag): void;
  routeExtraFabricPo(id: string, step: 'hand' | 'raised' | 'cloth-in', poNo?: string): void;
  confirmOrder(id: string, note: string): void;                     // a pre-confirmed order is confirmed: measurement done, off hold, paid — now it can be planned
  prepTake(orderIds: string[], step: PrepStep): void;               // a pre-production team takes the pieces up
  prepDone(orderIds: string[], step: PrepStep, remark: string): void;
  uploadCad(orderId: string, fileName: string): void;
  prepBlock(orderIds: string[], step: PrepStep, reason: string | null): void;   // a desk marks orders blocked with a reason; null clears it                 // the CAD desk uploads the CAD file it made   // …and marks them done; compiling also approves the contrast fabric
  addContrast(orderId: string, fabricId: string, part: string, metres: number): void;   // bespoke extra fabric: to Shravani, she approves (no PO in PLM), cloth in
  editOrderSheet(id: string, patch: { logisticComment?: string; fabricId?: string; fit?: string; qty?: number; tag?: OrderTag; remarks?: string; spec?: Partial<OrderSpec>; measurements?: Partial<OrderMeasurements>; pattern?: Partial<PatternFlags> }, note: string, who?: 'store' | 'unit'): void;
  /* production's two answers to a changed sheet */
  markChangeSeen(orderIds: string[]): void;
  markFactoryTold(orderIds: string[]): void;
  unplanOrders(orderIds: string[], note: string): void;
  reissueSheet(orderIds: string[]): void;
  submitPlan(factoryId: string, orderIds: string[], force?: boolean): string;   // capacity is a cap; force is a decision someone takes on the record
  scanOrders(orderIds: string[], stage: CustomerOrderStage): void;
  /* the vehicle round, piece by piece: received pieces get the RTS scan and one
     GRN; pieces not on the vehicle stay with the factory and are marked short;
     rejected pieces go back to the factory with the reason on the record */
  receiveRound(factoryId: string, round: { received: string[]; short: string[]; rejected: { id: string; reason: string }[]; vehicle: string; note: string }): void;
  closePlan(planId: string): void;
  addVendor(v: { name: string; kind: VendorKind; location: string; region: string; leadDays: number; moq: number; enigma: NonNullable<Vendor['enigma']> }): string;   // sourcing: a vendor as Enigma's Add Vendor form takes it
  saveDbVendor(id: string | null, f: { name: string; kind: VendorKind; location: string; region: string; email: string | null; leadDays: number; moq: number; specialising?: GarmentCategory[]; supplies?: string[]; compliance?: FactoryCompliance | null }): string;   // the factory and cloth-vendor databases (15 Nov 2026)
  updateVendor(id: string, patch: Partial<Pick<Vendor, 'tailors' | 'distanceKm' | 'leadDays' | 'moq' | 'dailyTarget' | 'corporate' | 'urgentReserve' | 'mtm' | 'location' | 'region' | 'blockWindowDays' | 'enigma' | 'name' | 'kind'>>): void;
  raiseExtraFabric(input: Pick<ExtraFabricRequest, 'orderId' | 'metres' | 'reason' | 'panel' | 'note'> & Partial<Pick<ExtraFabricRequest, 'material' | 'trimId' | 'qty'>>): void;   // one piece of a bundle, never the whole bundle
  decideExtraFabric(id: string, status: 'approved' | 'declined' | 'sent', reason?: string): void;
  /* warehouse — bespoke */
  reportMillStock(fabricId: string, available: boolean, metres?: number): void;
  inwardBespoke(code: string): { ok: boolean; orderNo?: string };
  importMillSheet(millId: string, text: string): number;
  saveMillStock(updates: { fabricId: string; metres: number }[], millId: string): void;
  callBespokeFabric(orderIds: string[]): void;
  receiveFabricGrn(fabricId: string, metres?: number): void;
  /* hub — RTW fulfilment */
  fulfilOrder(id: string): void;
  /* swatch books */
  dispatchSwatchBook(storeId: string, kind: 'MTM' | 'RTW' | 'BESPOKE', copies: number, from: string): void;
  askSwatchBooks(kind: 'MTM' | 'RTW' | 'BESPOKE', copies: number, reason: string): void;        // store → the unit
  answerBookRequest(id: string, decision: 'shipped' | 'declined', note?: string): void;          // warehouse: dispatch the books, or say why not
  receiveSwatchBook(id: string): void;
  advanceOrder(id: string): void;
  /* production moves the ship-by date of open MTM pieces, with the reason; the store sees the move */
  reviseShipBy(moves: { id: string; to: string }[], reason: string): void;
  cancelOrder(id: string): void;
  requestStock(input: Pick<StockRequest, 'optionId' | 'styleName' | 'size' | 'qty' | 'fromStoreId' | 'note'> & { purpose?: StockRequest['purpose'] }): void;
  respondStockRequest(id: string, status: StockRequest['status']): void;
}

let seq = 0;
/* The prototype's clock is fixed at TODAY so the seeded history is coherent.
   Writes advance from there in real time, so an edit reads "just now", not "in 1d". */
const BOOT = Date.now();
/* bump to reseed the demo data in every browser */
/* the invoice BSC raises on the factory for the BOM lines BSC sends; one live invoice per style, regenerated in place until the PO mail has gone */
function makeSupplyInvoice(db: Db, o: ProductionOrder) {
  if (bomOpenOf(o).open.length) return;   // 18 Nov 2026: no invoice until every BOM line has its vendor
  const lines = supplyLinesOf(o); const amount = lines.reduce((a, l) => a + l.amount, 0); if (!lines.length || !amount) return;
  const prev = (o.poInvoices ?? []).find(i => i.lines?.length);
  const no = prev?.no ?? `BSC/INV/${String(4100 + db.orders.reduce((a, x) => a + (x.poInvoices ?? []).filter(i => i.lines).length, 0) + 1)}`;
  const inv = { id: prev?.id ?? `inv-${Date.now().toString(36)}`, doc: 'invoice' as const, direction: 'bsc-to-factory' as const, kind: (lines.some(l => o.bom.find(b => b.item === l.item)?.kind === 'fabric') ? 'fabric' : 'trim') as 'fabric' | 'trim', no, amount, what: `Material sent by BSC: ${lines.map(l => l.item).join(', ')}`, file: `${no.replace(/\//g, '-')}.pdf`, on: new Date(TODAY).toISOString(), by: 'PLM', note: 'generated from the BOM lines BSC sends', lines };
  o.poInvoices = prev ? (o.poInvoices ?? []).map(i => i.id === prev.id ? inv : i) : [...(o.poInvoices ?? []), inv];
  (o.activity = o.activity ?? []).push({ at: new Date(TODAY).toISOString(), who: 'PLM', what: `Invoice ${no} ${prev ? 'regenerated' : 'generated'} for what BSC sends · ₹${amount} · ${lines.length} line${lines.length === 1 ? '' : 's'}` });
}
/* 19 Nov 2026: Desai's changes go onto the BOM: a new vendor on a line, and a short line split into what BSC supplies and the rest */
function applyDesai(db: Db, o: ProductionOrder, lines: TransferNote['lines'], ref: string, at: string, by: string): string[] {
  const changed: string[] = [];
  lines.forEach(l => { const line = o.bom[l.idx]; const was = line?.vendor ?? db.vendors.find(v => v.id === (line?.kind === 'fabric' ? o.pack?.fabric.vendorId : o.pack?.fabric.trimVendorId))?.name ?? null; if (line && l.vendor && l.vendor !== was) { changed.push(`${l.item}: vendor ${was ?? 'none'} → ${l.vendor}`); line.vendor = l.vendor; } });
  lines.forEach(l => { if (l.sendQty >= l.bomQty) return; const line = o.bom[l.idx]; if (!line || line.qtyPerPc == null) return;
    const f = l.bomQty ? l.sendQty / l.bomQty : 0; const restQty = Math.round((l.bomQty - l.sendQty) * 100) / 100;
    const rest: BomLine = { ...JSON.parse(JSON.stringify(line)), qtyPerPc: Math.round(line.qtyPerPc * (1 - f) * 10000) / 10000, options: [], chosen: null,
      suppliedBy: l.rest ?? 'bsc', vendor: l.rest === 'factory' ? null : (l.restVendor ?? null), rate: l.restRate ?? line.rate, restOf: { note: ref, on: at, by, qty: restQty } };
    if (f === 0) o.bom[l.idx] = { ...rest, spec: line.spec }; else { line.qtyPerPc = Math.round(line.qtyPerPc * f * 10000) / 10000; o.bom.push(rest); }
    changed.push(`${l.item}: ${l.sendQty} of ${l.bomQty} ${l.unit} from BSC, the rest ${l.rest === 'factory' ? 'by the factory' : l.rest === 'nominated' ? `from ${l.restVendor ?? 'a nominated vendor'}, bought by the factory` : `bought by BSC${l.restVendor ? ` from ${l.restVendor}` : ''}, to send later`}`); });
  if (changed.length) o.bomRevisions = [...(o.bomRevisions ?? []), { on: at, by, why: `Desai on ${ref}: ${changed.join('; ')}` }];
  return changed;
}
/* 20 Nov 2026 (user): when a PO draft is sent for approval it goes to Desai first: the BOM lines BSC supplies, for the pcs on the PO; he confirms or updates them, then the approvers act */
/* 26 Nov 2026: a revised PO re-reads what BSC still has to send: a line no longer needed is struck through (not to be sent),
   a changed quantity shows what it was; what is already sent stays as sent */
function reviseSendList(db: Db, o: ProductionOrder, rev: number) {
  const pcs = o.poDoc ? poTotalsOf(o.poDoc).pcs : o.orderQty; const at = now();
  const need = new Map(o.bom.map((l, idx) => ({ l, idx })).filter(({ l }) => suppliedByOf(o, l) === 'bsc' && l.qtyPerPc != null).map(({ l, idx }) => [idx, bomQtyOf(l, pcs)!]));
  (o.transfers ?? []).forEach(t => { if (t.sentOn) return; t.lines.forEach(l => { if (l.sentOn || l.dropped) return; const q = need.get(l.idx) ?? 0;
    if (!q) l.dropped = { on: at, why: `not needed on revision ${rev} of the PO` };
    else if (q !== l.bomQty) { l.was = l.bomQty; l.bomQty = q; l.sendQty = q; } }); });
  /* 7 Dec 2026: anything already sent beyond the new need has to come back */
  const sentBy = new Map<number, { qty: number; l: TransferNote['lines'][number] }>(); (o.transfers ?? []).forEach(t => t.lines.forEach(l => { if (!(l.sentOn || t.sentOn) || l.dropped) return; const x = sentBy.get(l.idx); sentBy.set(l.idx, { qty: (x?.qty ?? 0) + l.sendQty, l }); }));
  sentBy.forEach(({ qty, l }, idx) => { const back = Math.round((qty - (need.get(idx) ?? 0)) * 100) / 100; const open = (o.materialReturns ?? []).filter(r => r.idx === idx && !r.receivedOn).reduce((a, r) => a + r.qty, 0);
    if (back - open > 0) o.materialReturns = [...(o.materialReturns ?? []), { id: `ret-${Date.now().toString(36)}-${idx}`, idx, item: l.item, unit: l.unit, qty: Math.round((back - open) * 100) / 100, rate: l.rate, rev, on: at }]; });
  makeTransfer(db, o);
  const gone = (o.transfers ?? []).flatMap(t => t.lines.filter(l => l.dropped?.on === at)); if (gone.length) (o.activity = o.activity ?? []).unshift({ at, who: 'PLM', what: `Revision ${rev}: ${gone.map(l => l.item).join(', ')} no longer to be sent by BSC` });
}
function makeStockCheck(o: ProductionOrder, pcsOn?: number) {
  const pcs = pcsOn || o.orderQty || 0;
  const lines = o.bom.map((l, idx) => ({ l, idx })).filter(({ l }) => suppliedByOf(o, l) === 'bsc' && l.qtyPerPc != null).map(({ l, idx }) => { const q = bomQtyOf(l, pcs)!;
    const rate = l.rate ?? (l.kind === 'fabric' ? (o.pack?.fabric.rate ?? o.pack?.fabric.cpm ?? 0) : 0);
    return { idx, item: l.item, unit: l.unit, rate, bomQty: q, sendQty: q, rest: null, remark: null }; });
  if (!lines.length) return;
  o.stockCheck = { on: new Date(TODAY).toISOString(), checkedOn: null, by: null, lines };
}
/* 19 Nov 2026: the transfer note for the BOM lines BSC sends, written when the PO is raised; it waits with Desai */
function makeTransfer(db: Db, o: ProductionOrder, only?: number[]) {
  const pcs = o.poDoc ? poTotalsOf(o.poDoc).pcs : o.orderQty;
  const open = (o.transfers ?? []).find(t => !t.sentOn);
  const cand = only ? o.bom.map((l, idx) => ({ l, idx })).filter(x => only.includes(x.idx)) : untransferredOf(o).concat(open ? open.lines.map(x => ({ l: o.bom[x.idx], idx: x.idx })) : []);
  const seen = new Set<number>();
  const lines = cand.filter(x => x.l && !seen.has(x.idx) && (seen.add(x.idx), true)).map(({ l, idx }) => { const q = bomQtyOf(l, pcs)!;
    const rate = l.rate ?? (l.kind === 'fabric' ? (o.pack?.fabric.rate ?? o.pack?.fabric.cpm ?? 0) : 0);
    return { idx, item: l.item, unit: l.unit, rate, bomQty: q, sendQty: q, rest: null, remark: null }; });
  if (!lines.length) return;
  const n = db.orders.reduce((a, x) => a + (x.transfers ?? []).length, 0) + 1;
  const t: TransferNote = open ? { ...open, lines } : { id: `tn-${Date.now().toString(36)}-${n}`, no: `BSC/TN/${String(2200 + n)}`, on: new Date(TODAY.getTime()).toISOString(), lines, sentOn: null, by: null, invoiceNo: null, mail: null, dispatch: null };
  o.transfers = open ? (o.transfers ?? []).map(x => x.id === open.id ? t : x) : [...(o.transfers ?? []), t];
  (o.activity = o.activity ?? []).push({ at: new Date(TODAY).toISOString(), who: 'PLM', what: `Transfer note ${t.no} ${open ? 'rewritten' : 'written'} for what BSC sends · ${lines.length} line${lines.length === 1 ? '' : 's'} · with Desai` });
}
const SEED_VERSION = 199;
const now = () => new Date(TODAY.getTime() + (Date.now() - BOOT)).toISOString();

let saveWarned = false;
export const useAppStore = create<AppState>()(persist((set, get) => {
  /* who did it: the acting team's person (the portal you are in), else the signed-in person */
  const who = () => { const st = get(); const pr = !st.demoAll ? st.portalRole : null; const me = PEOPLE.find(p => p.id === st.personId);
    if (pr && me?.role !== pr) { const p = PEOPLE.find(x => x.role === pr && (pr !== 'warehouse' || x.id === 'prince')); if (p) return p.name; }
    return me?.name ?? 'System'; };
  /* the desk log: one line per action with its time, never edited; the data behind how long each desk takes */
  const logPrep = (o: CustomerOrder, step: PrepStep, action: PrepEvent['action'], note: string | null = null) => {
    o.prepLog = [...(o.prepLog ?? []), { step, action, by: who(), at: now(), note }]; };
  const round2 = (n: number) => Math.round(n * 100) / 100;
/* every sourcing action starts from a well-formed handoff state */
const ensureSourcing = (o: ProductionOrder) => { o.sourcing = o.sourcing ?? { stage:'vendors', submittedOn: null, extension: null, fabricPo: null }; };
/* what one MTM order holds on the shelf: its own costed consumption × pieces,
   falling back to the house average only when the sheet has no consumption */
const orderMetres = (o: { qty: number; consumptionM?: number | null }) => round2((o.consumptionM ?? METRES_PER_SHIRT) * o.qty);
/* stages past the point the cloth left the shelf — it is spent, not reserved */
const MTM_SPENT = ['in-transit', 'in-factory', 'out-factory', 'rts', 'dispatched', 'delivered', 'hemming'];

const touch = (fn: (db: Db) => void, msg?: string, tone: Toast['tone'] = 'ok') => {
    const prev = get().db;
    const db = structuredClone(prev); fn(db);
    set({ db, undoStack: [...get().undoStack, { db: prev, label: msg ?? 'that change' }].slice(-10) });
    if (msg) get().toast(msg, tone, true);
  };
  const log = (o: ProductionOrder, what: string) => o.activity.unshift({ at: now(), who: who(), what });
  /* The cloth becomes real at the PO, so it joins the fabric master here: an RTW
     fabric was only ever a quote until now, which is why nobody downstream could
     see it. Mint the row from the offer design accepted — name, composition,
     width, rate, the mill's article — then raise the same PO row the master
     already understands, so sourcing chases it and the warehouse receives it on
     the screens they already use. Shared by "raise the PO" and "push PO". */
  const mintFabricPo = (db: Db, o: ProductionOrder, q: FabricQuote) => {
    const no = `FPO #${2400 + db.orders.filter(x => x.sourcing?.fabricPo).length + 1}`;
    o.fabricMetres = o.fabricMetres ?? q.moq;                 // uncosted → the mill's minimum
    o.sourcing = { ...o.sourcing!, stage:'po-raised', fabricPo: { no, on: now(), metres: o.fabricMetres } };
    o.fabricBlocked = o.fabricMetres;
    const v = db.vendors.find(x => x.id === q.vendorId);
    const b = o.fabricBrief;
    const fabName = b?.look ? `${b.look}${b.colour ? ` - ${b.colour}` : ''}` : `${o.styleName}`;
    let f = db.fabrics.find(x => x.vendorId === q.vendorId && x.name.toLowerCase() === fabName.toLowerCase());
    if (!f) {
      f = { id:`fab-${Date.now().toString(36)}`,
        code: o.enigmaCode ?? `NO${(v?.name ?? 'XX').slice(0, 2).toUpperCase()}${fabName.replace(/[^A-Za-z]/g, '').slice(0, 6).toUpperCase().padEnd(6, 'X')}-${1600 + db.fabrics.length}`,
        name: fabName, bucket:'NON_CORE', family: /linen/i.test(q.composition ?? '') ? 'Linen' : 'Poplin',
        vendorId: q.vendorId, international: v?.kind === 'International mill',
        stockMetres: 0, reservedMetres: 0, thresholdMetres: v?.kind === 'International mill' ? 3 : 7, incomingMetres: 0,
        millAvailable: null, millStockMetres: null, millReportedAt: null, onHold: false, paused: null, weeklySalesShirts: Array(12).fill(0),
        vendorCode: q.vendorCode ?? o.vendorFabricCode ?? null, composition: q.composition, widthIn: q.widthCm ? Math.round(q.widthCm / 2.54) : null, cpm: q.cpm, mrp: null, swatchBook: null };
      db.fabrics.push(f);
    }
    f.cpm = f.cpm ?? q.cpm; f.incomingMetres = (f.incomingMetres ?? 0) + o.fabricMetres;
    o.enigmaCode = o.enigmaCode ?? f.code;
    /* the fabric PO is what fills the tracker's Fabric Details: vendor, the mill's article, the Enigma code, CPM, blocked */
    o.fabricVendorId = q.vendorId; o.costing.cpm = q.cpm; if (q.vendorCode) o.vendorFabricCode = q.vendorCode;
    o.fabricSupply = { boughtOn: now(), sentToFactoryOn: o.fabricSupply?.sentToFactoryOn ?? null, metresSent: o.fabricSupply?.metresSent ?? null, receipt: o.fabricSupply?.receipt ?? null };
    db.fabricPos = db.fabricPos ?? [];
    db.fabricPos.unshift({ id:`fpo-${Date.now().toString(36)}`, poNo: `FPO-${7100 + db.fabricPos.length}`, fabricId: f.id, vendorId: q.vendorId,
      metres: o.fabricMetres, raisedOn: now(), source:'manual', expectedOn: iso(addDays(TODAY, q.leadDays)),
      vendorConfirmedOn: null, vendorConfirmedBy: null,
      remark: `RTW bulk · ${o.styleName} · chosen by design at ₹${q.cpm}/m${q.moq > 0 ? ` · MOQ ${q.moq} m` : ''}`, receivedOn: null });
    const fm = o.milestones.find(m => m.key === 'Fabric PO'); if (fm && !fm.actual) fm.actual = now();
    log(o, `Fabric PO ${no} raised by design · ${o.fabricMetres} m from ${v?.name} at ₹${q.cpm}/m`);
  };
  /* every inward raises a numbered Goods Received Note */
  const grn = (db: Db, g: Omit<Grn, 'id' | 'grnNo' | 'receivedOn' | 'by' | 'invoiceNo' | 'poNo' | 'financeSeenOn'> & { invoiceNo?: string | null; poNo?: string | null }) => {
    db.grns = db.grns ?? []; const n = db.grns.length + 1; const grnNo = `GRN-26-${String(n).padStart(4, '0')}`;
    /* the note goes to finance the moment it is written — with the PO it was received against */
    db.grns.unshift({ ...g, id: `grn-${Date.now().toString(36)}-${n}`, grnNo, receivedOn: now(), by: who(), invoiceNo: g.invoiceNo ?? null, poNo: g.poNo ?? (g.kind === 'rtw-po' || g.kind === 'fabric' ? g.ref : null), financeSeenOn: null }); return grnNo; };

    /* approved (or approval skipped): a new PO is raised and mailed; a revision replaces the PO and the new one is mailed */
    const finishPoApproval = (orderId: string, a: PoApproval, revision: boolean, poNo: string | null = null) => { if (!a.doc) return;
      /* the last approval: a new PO is raised and mailed; a revision replaces the PO and the new one is mailed — no send step for production */
      if (!revision) { get().raisePoOnReply(orderId, a.vendorId, a.fabricBy, a.doc, poNo); get().sendPoMail(orderId); }
      else touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o?.poDoc) return; const rev = (o.poDoc.revision ?? 1) + 1; const t = poTotalsOf(a.doc!);
        o.poHistory = [...(o.poHistory ?? []), { rev: o.poDoc.revision ?? 1, doc: JSON.parse(JSON.stringify(o.poDoc)), from: o.poHistory?.length ? o.poHistory[o.poHistory.length - 1].to : (o.poDate ?? now()), to: now(), by: who(), why: a.note }];   // 26 Nov 2026: the version it replaces, kept and mapped to the new one
        o.poDoc = { ...a.doc!, revision: rev }; o.finalFob = Math.round(t.avgRate * 100) / 100 || o.finalFob; o.orderQty = t.pcs || o.orderQty;
        const logi = a.doc!.charges.find(c => /logistic|freight|transport/i.test(c.label)); o.poCosts = { logistics: logi?.amount ?? null, other: a.doc!.charges.filter(c => c !== logi) };
        reviseSendList(db, o, rev); o.poEdit = null; if (o.poMail) { o.poMail.sentOn = now(); o.poMail.mail = null; }
        log(o, `${o.poNo} revised to revision ${rev} and mailed to the factory and the merchandiser · ${t.pcs} pcs · ₹${Math.round(t.total)}`); },
        'Revised PO approved and mailed to the factory.');
    };
  return {
    db: SEED, role: 'design', personId: 'kunal', storeId: 'plh', factoryId: 'mahendra', toasts: [], undoStack: [], views: [], settings: { ppFreezeHours: 2, quiet: true }, demoAll: false, portalRole: null,   /* 5 Dec 2026: walkthrough is opt-in; each portal behaves as if that team had signed in */ setPortalRole: r => { if (get().portalRole !== r) set({ portalRole: r }); },
    setDemoAll: v => { set({ demoAll: v }); get().toast(v ? 'Walkthrough mode on — every team\u2019s screens and buttons are open to you. Each one still says whose step it is.' : 'Walkthrough mode off — every screen still opens, but you only change what your team does; the rest is view only.'); },
    setQuiet: on => { set(s => ({ settings: { ...s.settings, quiet: on } })); },
    setFreezeHours: h => { set(s => ({ settings: { ...s.settings, ppFreezeHours: Math.max(0, Math.min(24, h)) } })); get().toast(`Freeze window set to ${Math.max(0, Math.min(24, h))} h — orders punched since then are held back from the plan.`); },
    setRole: r => set({ role: r, personId: PEOPLE.find(p => p.role === r)!.id }),
    setPerson: id => set({ personId: id, role: PEOPLE.find(p => p.id === id)!.role }),
    setStore: id => set({ storeId: id }),
    setFactory: id => set({ factoryId: id }),
    /* the merchandiser's own count for the day — production sees it against the scans */
    logFactoryOutput(factoryId, date, pieces, note) {
      touch(db => { db.factoryOutputs = db.factoryOutputs ?? [];
        const day = date.slice(0, 10); const found = db.factoryOutputs.find(f => f.factoryId === factoryId && f.date === day);
        if (found) { found.pieces = pieces; found.note = note; found.by = who(); found.at = now(); }
        else db.factoryOutputs.unshift({ id:`fo-${Date.now().toString(36)}`, factoryId, date: day, pieces, note, by: who(), at: now() });
      }, `Output logged — ${pieces} piece${pieces === 1 ? '' : 's'} for ${date.slice(0, 10)}. The production unit sees it against the scans.`);
    },
    markFactoryRead(orderIds) { touch(db => orderIds.forEach(id => { const o = (db.customerOrders ?? []).find(x => x.id === id); if (o) o.changeFactorySeenOn = now(); }), 'Acknowledged — the change is with the floor.'); },
    toast: (text, tone = 'ok', undo = false) => { const id = ++seq; const undoAt = get().undoStack.length;
      set(s => ({ toasts: [...s.toasts, { id, text, tone, undo, undoAt }] }));
      setTimeout(() => set(s => ({ toasts: s.toasts.filter(t => t.id !== id) })), undo ? 7000 : 3800); },
    saveView: (name, href) => { set(s => ({ views: [...s.views, { id:`v-${Date.now().toString(36)}`, name, href }] })); get().toast(`Saved \u201C${name}\u201D \u2014 it is in the sidebar now.`); },
    deleteView: id => set(s => ({ views: s.views.filter(v => v.id !== id) })),
    /* undo the change a specific toast is attached to — refuses once something
       else has landed on top, so two toasts can never revert the same thing */
    undoTo: depth => { if (get().undoStack.length !== depth) { get().toast('Something else changed since — undo from the record instead.', 'warn'); return; } get().undo(); },
    undo: () => { const stack = get().undoStack; const last = stack[stack.length - 1]; if (!last) return;
      set({ db: last.db, undoStack: stack.slice(0, -1), toasts: [] });
      const id = ++seq; set(s => ({ toasts: [...s.toasts, { id, text: `Undone — ${last.label.replace(/\.$/, '')}`, tone: 'ok' as const }] }));
      setTimeout(() => set(s => ({ toasts: s.toasts.filter(t => t.id !== id) })), 3000); },
    /* the blobs go with it, so nothing on the stack could be restored intact */
    reset: () => { void clearFiles(); set({ db: structuredClone(SEED), undoStack: [] }); get().toast('Workspace reset to seed.'); },

    /* ---------- planning & design ---------- */
    createRequirement(input) {
      const id = `ord-${Date.now().toString(36)}`;
      touch(db => db.orders.unshift({
        ...input, id, poNo: null, fabricQuotes: [], fabricVendorId: null, fabricMetres: null, vendorId: null, poDate: null, finalFob: null,
        costingClosure: { revised: null, plan: iso(addDays(TODAY, 10)), actual: null },
        bom: (input as { bom?: BomLine[] }).bom?.length ? (input as { bom?: BomLine[] }).bom! : defaultBom(input.category as GarmentCategory, input.styleName, input.fabricNominated), costing: defaultCosting(input.category as GarmentCategory),
        sampleVendorId: null, samples: [], materials: [], qcAudits: [],
        merchant: null, jobCardNo: null, fabricReady: false, trimsReady: false, milestones: [],
        shipheroName: input.styleName, vendorFabricCode: null, enigmaCode: null, fabricBlocked: null,
        sourcing: { stage: 'vendors', submittedOn: null, extension: null, fabricPo: null },
        cutQty: null, deliveredQty: null, rejectedQty: null, receipts: [], split: null, status: 'Requirement',
        activity: [{ at: now(), who: who(), what: 'Requirement created' }],
      }), 'Requirement created. Add the prototype, BOM and tech pack, then send it — sourcing and production start from there.');
      return id;
    },
    updateRequirement(id, patch) { touch(db => { const o = db.orders.find(x => x.id === id); if (!o) return; Object.assign(o, patch); log(o, `Requirement updated · ${Object.keys(patch).join(', ')}`); }, 'Saved.'); },
    handToSourcing(id) { touch(db => { const o = db.orders.find(x => x.id === id); if (!o) return; o.status = 'Quoting'; o.sourcing = { stage:'vendors', submittedOn: null, extension: null, fabricPo: null }; log(o, `Sent to production · ${o.fabricBrief ? `${o.fabricBrief.look}${o.fabricBrief.composition ? ` · ${o.fabricBrief.composition}` : ''}${o.fabricBrief.colour ? ` · ${o.fabricBrief.colour}` : ''}` : 'no fabric brief'}`); }, 'Sent — production proposes a factory, and sourcing puts a vendor against the cloth, at the same time.'); },
    logProto(orderId, standIn) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; o.proto = o.proto ?? { standIn: null, rounds: [], skipped: null };
        if (standIn.trim()) o.proto.standIn = standIn.trim(); o.proto.skipped = null;
        o.proto.rounds.push({ round: o.proto.rounds.length + 1, submittedOn: now(), reviewedOn: null, reviewedBy: null, comments: [], decision: 'pending' });
        log(o, `Prototype round ${o.proto.rounds.length} back from the unit${o.proto.standIn ? ` · on ${o.proto.standIn}` : ''}`); },
        'Prototype logged — it is on design\'s desk.');
    },
    reviewProto(orderId, round, comments, decision) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); const r = o?.proto?.rounds.find(x => x.round === round); if (!o || !r) return;
        r.comments = comments; r.decision = decision; r.reviewedOn = now(); r.reviewedBy = who();
        log(o, decision === 'approved' ? `Prototype approved on round ${round}` : `Prototype round ${round} sent back — ${comments.filter(c => c.major).length} major comment(s)`); },
        decision === 'approved' ? 'Prototype approved. Fill the BOM, attach the tech pack, then send it to sourcing.' : 'Sent back — the unit owes another prototype.', decision === 'approved' ? 'ok' : 'warn');
    },
    skipProto(orderId, reason) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; o.proto = { standIn: o.proto?.standIn ?? null, rounds: o.proto?.rounds ?? [], skipped: { by: who(), on: now(), reason } };
        log(o, `No prototype needed — ${reason}`); }, 'Recorded — no prototype for this style, with the reason.');
    },
    updateShortlist(orderId, list) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; o.fabricShortlist = list; if (o.fabricPick && !list.some(l => l.id === o.fabricPick!.shortlistId)) o.fabricPick = null;
        if (list.length && !o.fabricBrief) o.fabricBrief = { look: list[0].look, composition: list[0].composition, colour: list[0].colour, weightGsm: null, referenceFabricId: list[0].referenceFabricId, notes: list[0].note };
        log(o, `Fabric shortlist · ${list.length} candidate${list.length === 1 ? '' : 's'}`); }, list.length > 1 ? `${list.length} candidates — sourcing picks one.` : 'Saved.');
    },
    pickFromShortlist(orderId, shortlistId, why) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); const c = o?.fabricShortlist?.find(x => x.id === shortlistId); if (!o || !c) return;
        o.fabricPick = { shortlistId, by: who(), on: now(), why };
        o.fabricBrief = { look: c.look, composition: c.composition, colour: c.colour, weightGsm: o.fabricBrief?.weightGsm ?? null, referenceFabricId: c.referenceFabricId, notes: [c.note, why].filter(Boolean).join(' · ') };
        const fl = o.bom.find(l => l.kind === 'fabric'); if (fl) { fl.item = c.look; fl.spec = [c.composition, c.colour].filter(Boolean).join(' · ') || fl.spec; }
        log(o, `Sourcing picked "${c.look}" from the shortlist — ${why}`); }, 'Cloth picked from the shortlist. Now add the vendor for it.');
    },
    markMaterialsCovered(orderId) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; o.materialsCovered = { on: now(), by: who() }; o.trimsReady = true;
        log(o, 'Trims and packaging covered — on the shelf or on a dated bulk order'); }, 'Materials covered. Allocation and the job card can go ahead.');
    },
    updateBom(id, bom) { touch(db => { const o = db.orders.find(x => x.id === id); if (!o) return; o.bom = bom; log(o, `BOM updated · ${bom.length} lines`); }, 'BOM saved.'); },
    decideOption(optionId, decision, note, qty) {
      touch(db => { const o = db.options.find(x => x.id === optionId); if (!o) return;
        if (decision === 'promote-to-core') o.core = true;
        if (decision === 'reorder') o.incomingQty += qty ?? 150;
        /* reintroduce = make it active again; the PO is the same reorder step,
           taken in the same click when there is nothing left on the shelf */
        if (decision === 'reintroduce') { o.inactive = null; if (qty) o.incomingQty += qty; }
        if (decision === 'make-inactive' || decision === 'liquidate') o.inactive = { on: now(), by: who(), reason: note.trim() || (decision === 'liquidate' ? 'liquidated — pulled from displays' : 'taken off the shelf') };
        void note;
      }, decision === 'reorder' ? `Reorder for ${qty ?? 150} pcs raised — it now shows as incoming.`
        : decision === 'promote-to-core' ? 'Promoted to core. It will now be replenished.'
        : decision === 'reintroduce' ? (qty ? `Active again, and ${qty} pcs on order.` : 'Active again — it is back in the option count.')
        : decision === 'make-inactive' ? 'Taken off the shelf. It keeps its history and stops being counted as a live option.'
        : 'Marked for liquidation, pulled from displays, and taken off the shelf.');
    },

    /* ---------- RTW planning review ---------- */
    startPlanningReview(input) {
      const id = `pr-${Date.now().toString(36)}`;
      touch(db => { db.planningReviews = db.planningReviews ?? []; db.planningReviews.unshift({ ...input, id, on: now(), by: who(), status: 'draft', approvedQty: null, approvedRatio: null, approvedOn: null, approvedBy: null, requirementId: null, constraintNote: '', displayExtra: null, moq: null }); },
        'Planning review started. The rate, the projection and the draft are saved as they stand today.');
      return id;
    },
    updatePlanningReview(id, patch) { touch(db => { const r = (db.planningReviews ?? []).find(x => x.id === id); if (!r || r.status === 'sent') return; Object.assign(r, patch); }, 'Saved.'); },
    approvePlanningReview(id, approvedQty, approvedRatio, constraintNote) {
      touch(db => { const r = (db.planningReviews ?? []).find(x => x.id === id); if (!r) return;
        r.approvedQty = approvedQty; r.approvedRatio = approvedRatio; r.constraintNote = constraintNote; r.status = 'approved'; r.approvedOn = now(); r.approvedBy = who(); },
        `Plan approved · ${approvedQty} pcs. Send it to design to raise the requirement.`);
    },
    logLostSale(optionId, size, storeId, note) {
      touch(db => { db.lostSales = db.lostSales ?? []; db.lostSales.unshift({ id: `ls-${Date.now().toString(36)}`, optionId, size, storeId, on: now(), by: who(), note }); }, 'Logged. Planning sees it on the option, size by size.');
    },
    setPlanningCount(key, needToOrder, note) {
      touch(db => { db.planningCounts = db.planningCounts ?? {}; if (needToOrder == null) delete db.planningCounts[key]; else db.planningCounts[key] = { needToOrder, note, by: who(), on: now() }; }, needToOrder == null ? 'Cleared.' : 'Saved beside the gap, with your name.');
    },
    sendPlanningReviewToDesign(id, category, subCategory, targetCost) {
      const r = (get().db.planningReviews ?? []).find(x => x.id === id);
      if (!r || r.status !== 'approved' || !r.approvedRatio || r.approvedQty == null) return null;
      const o = get().db.options.find(x => x.id === r.optionId);
      const reqId = get().createRequirement({
        category, subCategory, styleName: r.styleName, program: o?.core ? 'Core' : null, launchMonth: null, fit: null,
        orderQty: r.approvedQty, sizeBreakup: r.approvedRatio, targetInhouse: iso(addDays(TODAY, r.leadWeeks * 7)), targetCost,
        styleHandover: now(), fabricNominated: true, sourcingMode: 'bsc-buys', remarks: '',
        fabricBrief: { look: o?.fabricCode ? `Same cloth as before · ${o.fabricCode}` : 'Same cloth as the last run', composition: null, colour: null, weightGsm: null, referenceFabricId: null, notes: `Planning review · ${r.kind} · plan rate ${r.planRos.toFixed(1)}/wk (observed ${r.observedRos.toFixed(1)}) · ${r.coverWeeksTarget} wk cover after arrival${r.constraintNote ? ` · ${r.constraintNote}` : ''}` },
        proto: { standIn: null, rounds: [], skipped: { by: who(), on: now(), reason: r.kind === 'new' ? 'repeat of a new option — proto was on the first run' : 'repeat order — no prototype needed' } },
      } as Parameters<AppState['createRequirement']>[0]);
      touch(db => { const x = (db.planningReviews ?? []).find(y => y.id === id); if (x) { x.status = 'sent'; x.requirementId = reqId; } }, 'Sent to design as an RTW requirement. When design sends it on, it shows on the tracker as "no PO yet".');
      return reqId;
    },

    /* ---------- launches ---------- */
    createLaunch(input) {
      const id = `ln-${Date.now().toString(36)}`;
      touch(db => { db.launches = db.launches ?? []; db.launches.unshift({ ...input, id, receivedAtHo: null, pieces: [], marketingName: null, marketingBriefOn: null, launchedOn: null }); }, 'Added to the drop. Gates start ticking from here.');
      return id;
    },
    pushLaunchCodeToEnigma(id, code) {
      touch(db => { const l = (db.launches ?? []).find(x => x.id === id); const c = l?.designCodes?.find(x => x.code === code); if (!c || c.enigmaOn) return; c.enigmaOn = now();
        const o = db.orders.find(x => x.id === l!.orderId); if (o) log(o, `Design code ${code} created in Enigma`); }, `${code} created in Enigma.`);
    },
    launchDesk(id, step) {
      const WHAT: Record<LaunchDeskStep, string> = { handover: 'Handed to Yusuf with the design codes.', sticker: 'Stickers printed, one per design code.', photos: 'Photos shared for the website and the stores.', storesTold: 'Stores told: the style, its codes and the launch date.' };
      touch(db => { const l = (db.launches ?? []).find(x => x.id === id); if (!l || !l.designCode || l.desk?.[step]) return;
        l.desk = { ...(l.desk ?? {}), [step]: { on: now(), by: who() } };
        const o = db.orders.find(x => x.id === l.orderId); if (o) log(o, WHAT[step]); }, WHAT[step]);
    },
    mintLaunchDesignCode(id, d) {
      touch(db => { const l = (db.launches ?? []).find(x => x.id === id); if (!l || !l.receivedAtHo) return;
        const o = db.orders.find(x => x.id === l.orderId); const opt = db.options.find(x => x.id === l.optionId);
        const cat = (o?.category ?? l.styleName).toLowerCase();
        const fam = cat.includes('knit') && cat.includes('t-shirt') ? 'TEE' : cat.includes('jean') ? 'JEA' : cat.includes('kurta') ? 'KUR' : cat.includes('bottom') ? 'BOT' : 'SHI';
        const seq = 5600 + (db.launches ?? []).reduce((a, x) => a + Math.max(x.designCodes?.length ?? 0, x.designCode ? 1 : 0), 0);
        const code = `BOM-${fam}-RW-${seq}`; const t = now();
        const clothLine = o?.bom.find(b => b.kind === 'fabric'); const brief = o?.fabricBrief;
        const base: LaunchCodeDetails = { label: 'base', name: l.marketingName ?? l.styleName, cloth: clothLine?.item ?? (brief ? `${brief.look}${brief.composition ? ` · ${brief.composition}` : ''}` : null),
          category: /formal|boardroom|banker/i.test(`${o?.category ?? ''} ${l.styleName}`) ? 'Formal' : 'Casual', style: null, mrp: opt?.mrp ?? null, sizes: o?.sizeBreakup.map(x => x.size) ?? ['36', '38', '40', '42', '44', '46'], description: null };
        const prior = l.designCodes ?? (l.designCode ? [{ ...base, code: l.designCode, on: l.designCodeOn ?? t, by: l.designCodeBy ?? who(), enigmaOn: l.designCodeOn ?? null }] : []);
        const details: LaunchCodeDetails = { ...base, label: prior.length ? `variant ${prior.length + 1}` : 'base', ...Object.fromEntries(Object.entries(d ?? {}).filter(([, v]) => v !== undefined && v !== '')) } as LaunchCodeDetails;
        /* one style, several codes: each one is a row of its own with Enigma's details; the first also fills the old single field */
        l.designCodes = [...prior, { ...details, code, on: t, by: who(), enigmaOn: t, enigmaSyncedOn: t }];
        if (!l.designCode) { l.designCode = code; l.designCodeOn = t; l.designCodeBy = who(); }
        if (o) log(o, `Design code ${code} minted · ${details.label} · ${details.name} · created in Enigma`);
      }, 'Design code minted and created in Enigma with its name, cloth, price and sizes.');
    },
    updateLaunchCode(id, code, patch) {
      touch(db => { const c = (db.launches ?? []).find(x => x.id === id)?.designCodes?.find(x => x.code === code); if (!c) return; Object.assign(c, patch); if (c.enigmaOn) c.enigmaSyncedOn = now(); },
        'Saved. Enigma has the new details; the code stays the same.');
    },
    updateLaunch(id, patch) { touch(db => { const l = (db.launches ?? []).find(x => x.id === id); if (!l) return;
        if (patch.marketingName !== undefined && l.marketingName && patch.marketingName && patch.marketingName !== l.marketingName) l.nameHistory = [...(l.nameHistory ?? []), { name: l.marketingName, until: now(), by: who(), note: 'renamed' }];
        Object.assign(l, patch); }, patch.launchedOn ? 'Launched. It is live in stores and the option book now counts it.' : 'Saved.'); },
    allocateLaunch(id, pieces) {
      touch(db => { const l = (db.launches ?? []).find(x => x.id === id); if (!l) return;
        l.pieces = pieces === 'default' ? defaultLaunchPieces(l.styleName, STORES.filter(s => s.holdsRtwStock).map(s => s.id)) : pieces;
      }, 'Display & fit plan set — issued at COGS, kept out of sellable stock.');
    },
    dispatchLaunch(id, storeId) { touch(db => { const l = (db.launches ?? []).find(x => x.id === id); if (!l) return; l.pieces.forEach(p => { if ((storeId === 'all' || p.storeId === storeId) && !p.dispatchedOn) p.dispatchedOn = now(); }); }, storeId === 'all' ? 'Dispatched to every store. Each one now has a receipt to confirm.' : 'Dispatched.'); },
    receiveLaunch(id, storeId) { touch(db => { const l = (db.launches ?? []).find(x => x.id === id); if (!l) return; l.pieces.forEach(p => { if (p.storeId === storeId && p.dispatchedOn && !p.receivedOn) p.receivedOn = now(); }); }, 'Confirmed. Planning can see your displays are up.'); },

    /* ---------- option requests ---------- */
    createOptionRequest(i) {
      const id = `orq-${Date.now().toString(36)}`;
      touch(db => { db.optionRequests = db.optionRequests ?? [];
        const n = db.optionRequests.length + 1;
        db.optionRequests.unshift({ id, reqNo: `REQ-${String(n).padStart(3, '0')}`, category: i.category, brief: i.brief, raisedBy: who(), raisedOn: now(),
          liveBy: i.liveBy, targetCost: i.targetCost, optionCount: i.optionCount,
          options: Array.from({ length: i.optionCount }, (_, k) => ({ id:`${id}-o${k + 1}`, index: k + 1, note: i.notes[k] ?? '', status:'open' as const, offers: [], sentOn: null, extension: null, closed: null, fabricId: null, fabricPoId: null })),
          bom: i.bom }); },
        `Request raised — ${i.optionCount} option${i.optionCount === 1 ? '' : 's'} for sourcing to fill.`);
      return id;
    },
    updateOptionAsk(requestId, optionId, ask, note) { touch(db => { const r = (db.optionRequests ?? []).find(x => x.id === requestId); const o = r?.options.find(x => x.id === optionId); if (!o) return; o.ask = ask; if (note.trim()) o.note = note.trim(); }, 'Ask saved — sourcing shops against it.'); },
    updateRequestBom(id, bom) { touch(db => { const r = (db.optionRequests ?? []).find(x => x.id === id); if (r) r.bom = bom; }, 'Bill of materials saved.'); },
    /* One vendor per slot. A second "add" while one is live replaces it — the
       old one stays on the record as withdrawn, so the history is not lost. */
    addRequestOffer(id, optionId, o) {
      touch(db => { const opt = (db.optionRequests ?? []).find(x => x.id === id)?.options.find(x => x.id === optionId); if (!opt || opt.status === 'closed' || opt.status === 'po-raised') return;
        opt.offers.filter(x => !x.rejected && !x.selected).forEach(x => (x.rejected = { by: who(), on: now(), reason:'replaced by sourcing' }));
        opt.offers.push({ ...o, id:`off-${Date.now().toString(36)}-${opt.offers.length}`, selected: false, chosenBy: null, chosenOn: null, rationale:'', rejected: null, extensionAsked: null }); },
        'Vendor put against the option.');
    },
    updateRequestOffer(id, optionId, offerId, patch) {
      touch(db => { const o = (db.optionRequests ?? []).find(x => x.id === id)?.options.find(x => x.id === optionId)?.offers.find(x => x.id === offerId); if (!o || o.selected) return;
        Object.assign(o, patch); }, 'Vendor updated.');
    },
    /* the mill will not hold, or sourcing wants a different vendor: the current
       one is withdrawn (kept as history) and the option goes back to "add vendors" */
    removeRequestOffer(id, optionId, offerId) {
      touch(db => { const opt = (db.optionRequests ?? []).find(x => x.id === id)?.options.find(x => x.id === optionId); if (!opt) return;
        const o = opt.offers.find(x => x.id === offerId); if (!o || o.selected) return;
        o.rejected = { by: who(), on: now(), reason:'withdrawn by sourcing — the mill would not hold' }; o.extensionAsked = null;
        if (opt.extension) opt.extension.resolvedOn = now();
        opt.status = 'open'; opt.sentOn = null; }, 'Vendor withdrawn — the option is back with you to fill.', 'warn');
    },
    sendOptionToDesign(id, optionId) {
      touch(db => { const opt = (db.optionRequests ?? []).find(x => x.id === id)?.options.find(x => x.id === optionId); if (!opt || !opt.offers.length) return;
        opt.status = 'with-design'; opt.sentOn = now(); }, 'Sent to design — their call on this option.');
    },
    /* Design decides a slot is not happening. Kept, with the reason, because
       "we asked for ten and went with seven" is a fact the next meeting wants. */
    closeOption(id, optionId, reason) {
      touch(db => { const opt = (db.optionRequests ?? []).find(x => x.id === id)?.options.find(x => x.id === optionId); if (!opt || opt.status === 'po-raised') return;
        opt.status = 'closed'; opt.closed = { by: who(), on: now(), reason }; if (opt.extension) opt.extension.resolvedOn = now(); }, 'Option closed — not going ahead with this one.', 'warn');
    },
    reopenOption(id, optionId) {
      touch(db => { const opt = (db.optionRequests ?? []).find(x => x.id === id)?.options.find(x => x.id === optionId); if (!opt || opt.status !== 'closed') return;
        opt.closed = null; const live = opt.offers.some(x => !x.rejected); opt.status = live ? 'with-design' : 'open'; opt.sentOn = live ? now() : null; }, 'Option reopened.');
    },
    rejectRequestOffer(id, optionId, offerId, reason) {
      touch(db => { const opt = (db.optionRequests ?? []).find(x => x.id === id)?.options.find(x => x.id === optionId); const o = opt?.offers.find(x => x.id === offerId); if (!opt || !o || o.selected || opt.status === 'closed' || opt.status === 'po-raised') return;
        o.rejected = { by: who(), on: now(), reason }; o.extensionAsked = null;
        if (opt.offers.every(x => x.rejected)) { opt.status = 'open'; opt.sentOn = null; if (opt.extension) opt.extension.resolvedOn = now(); } },   // nothing left — back to sourcing for more
        'Rejected — the reason is on the record for sourcing.', 'warn');
    },
    askOptionExtension(id, optionId, offerId, note) {
      touch(db => { const opt = (db.optionRequests ?? []).find(x => x.id === id)?.options.find(x => x.id === optionId); if (!opt) return;
        opt.status = 'extension'; opt.extension = { askedOn: now(), by: who(), note, resolvedOn: null };
        const o = offerId ? opt.offers.find(x => x.id === offerId) : null; if (o) o.extensionAsked = { by: who(), on: now() }; },
        'Extension asked. Sourcing will go back to the mill.', 'warn');
    },
    extendRequestOffer(id, optionId, offerId, until) {
      touch(db => { const o = (db.optionRequests ?? []).find(x => x.id === id)?.options.find(x => x.id === optionId)?.offers.find(x => x.id === offerId); if (!o) return;
        o.holdUntil = until; o.extensionAsked = null; }, 'Hold extended.');
    },
    sendOptionBack(id, optionId) {
      touch(db => { const opt = (db.optionRequests ?? []).find(x => x.id === id)?.options.find(x => x.id === optionId); if (!opt) return;
        if (opt.extension) opt.extension.resolvedOn = now(); opt.offers.forEach(x => (x.extensionAsked = null)); opt.status = 'with-design'; opt.sentOn = now(); }, 'Back with design.');
    },
    /* Design's yes is one click: the mill is chosen, the cloth joins the fabric
       master with every detail off the sample, and the PO is raised against it
       so sourcing can chase it and the warehouse can receive it. */
    acceptOfferAndRaisePo(id, optionId, offerId, metres, rationale) {
      touch(db => { const r = (db.optionRequests ?? []).find(x => x.id === id); const opt = r?.options.find(x => x.id === optionId); const o = opt?.offers.find(x => x.id === offerId); if (!r || !opt || !o || o.rejected || opt.status === 'closed' || opt.status === 'po-raised' || opt.fabricPoId) return;
        opt.offers.forEach(x => (x.selected = x.id === offerId)); o.chosenBy = who(); o.chosenOn = now(); o.rationale = rationale;
        const v = db.vendors.find(x => x.id === o.vendorId);
        let f = o.fabricId ? db.fabrics.find(x => x.id === o.fabricId) : undefined;
        if (!f) {
          f = { id:`fab-${Date.now().toString(36)}`, code:`NO${(v?.name ?? 'XX').slice(0, 2).toUpperCase()}${o.name.replace(/[^A-Za-z]/g, '').slice(0, 6).toUpperCase().padEnd(6, 'X')}-${1600 + db.fabrics.length}`,
            name: o.name, bucket:'NON_CORE', family: /linen/i.test(o.composition) ? 'Linen' : /oxford/i.test(o.name) ? 'Oxford' : /twill|herringbone/i.test(o.name) ? 'Twill' : /check/i.test(o.name) ? 'Checks' : 'Poplin',
            vendorId: o.vendorId, international: v?.kind === 'International mill',
            stockMetres: 0, reservedMetres: 0, thresholdMetres: v?.kind === 'International mill' ? 3 : 7, incomingMetres: 0,
            millAvailable: null, millStockMetres: null, millReportedAt: null, onHold: true, paused: null, weeklySalesShirts: Array(12).fill(0),
            vendorCode: o.vendorCode, composition: o.composition, widthIn: o.widthIn, cpm: o.cpm, mrp: null, swatchBook: o.book };
          db.fabrics.push(f);
        }
        f.cpm = f.cpm ?? o.cpm; f.incomingMetres = (f.incomingMetres ?? 0) + metres; o.fabricId = f.id;
        db.fabricPos = db.fabricPos ?? [];
        const poId = `fpo-${Date.now().toString(36)}`;
        db.fabricPos.unshift({ id: poId, poNo:`FPO-${7100 + db.fabricPos.length}`, fabricId: f.id, vendorId: o.vendorId, metres, raisedOn: now(), source:'manual',
          expectedOn: iso(addDays(TODAY, o.leadDays)), vendorConfirmedOn: null, vendorConfirmedBy: null,
          remark: `${r.reqNo} option ${opt.index} · ${r.category} · chosen by ${who()} at ₹${o.cpm}/m · article ${o.vendorCode || '—'}`, receivedOn: null });
        opt.fabricId = f.id; opt.fabricPoId = poId; opt.status = 'po-raised';
        /* the cloth now has a life after the PO — swatches, designs, stores, online —
           and that life is a concept record. One per fabric, made here so the
           request's option and the swatch desk are the same thing, not two. */
        if (!db.concepts.some(c => c.fabricId === f.id)) db.concepts.push({
          id:`cn-${r.reqNo.toLowerCase()}-o${opt.index}`, name: o.name, kind:'new-fabric',
          brief:`${r.reqNo} · option ${opt.index}${opt.note ? ` — ${opt.note}` : ''}. ${r.brief}`, raisedBy: r.raisedBy, raisedOn: r.raisedOn,
          spec: null, baseFabricId: null, book: o.book ?? null, targetMonth: r.liveBy ?? null, fabricOptions: [], optionsSentOn: null, optionsExtension: null,
          fabricId: f.id, blockId: null, fabricPo: { on: now(), metres }, factoryId: null, patSentOn: null, rounds: [],
          approvalSentOn: now(), approvalBy: who(),   // a request's cloth is approved by the request itself — no sample gate on this path
          enigma: { template: null, consumptionBase: null, consumptionBuffer: null, options: [], configuredOn: null, by: null },
          naming: { oldName: o.name, newName: null, mrp: null, setOn: null }, marketing: null, liveOn: null, designs: [], swatch: null, online: null }); },
        'Chosen and the PO is raised — it is on the fabric master for sourcing to chase.');
    },
    /* ---------- sourcing ---------- */
    addFabricQuote(orderId, q) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; ensureSourcing(o);
        /* ONE vendor against a style — the same rule as an option. A second add
           replaces the one not yet chosen; the swap is on the activity log. */
        const prev = o.fabricQuotes.find(x => !x.selected); if (prev) log(o, `Vendor replaced · ${db.vendors.find(v => v.id === prev.vendorId)?.name} withdrawn by sourcing`);
        o.fabricQuotes = o.fabricQuotes.filter(x => x.selected);
        o.fabricQuotes.push({ ...q, id: `fq-${Date.now().toString(36)}`, selected: false, extendedOn: null, extensionAskedOn: null });
        if (o.status === 'Requirement') o.status = 'Quoting';
        if (!o.sourcing) o.sourcing = { stage:'vendors', submittedOn: null, extension: null, fabricPo: null };
        log(o, `Vendor added · ${db.vendors.find(v => v.id === q.vendorId)?.name} · ₹${q.cpm}/m · ${q.leadDays}d lead${q.blockValidUntil ? ` · holds until ${q.blockValidUntil.slice(0, 10)}` : ''}`); }, 'Vendor added with its terms.');
    },
    /* Dropping the last vendor is not "no options", it is "start again" — the
       stage goes back to sourcing, or nobody can act on the row again. */
    removeFabricQuote(orderId, quoteId) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; ensureSourcing(o);
        const q = o.fabricQuotes.find(x => x.id === quoteId); if (!q || q.selected) return;
        o.fabricQuotes = o.fabricQuotes.filter(x => x.id !== quoteId);
        if (o.fabricQuotes.length === 0) { o.sourcing.stage = 'vendors'; o.sourcing.submittedOn = null; o.sourcing.extension = null; }
        log(o, `Vendor removed · ${db.vendors.find(v => v.id === q.vendorId)?.name}${o.fabricQuotes.length === 0 ? ' — no options left, back to sourcing' : ''}`); }, 'Vendor removed.');
    },
    submitToDesign(orderId) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o || !o.fabricQuotes.length) return; ensureSourcing(o);
        o.sourcing = { ...(o.sourcing ?? { extension: null, fabricPo: null }), stage:'design-choice', submittedOn: now() };
        log(o, `${o.fabricQuotes.length} vendor option${o.fabricQuotes.length === 1 ? '' : 's'} sent to design to choose`); }, 'Sent to design. It is their turn to choose.');
    },
    askExtension(orderId, note, quoteId) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; ensureSourcing(o);
        o.sourcing = { ...o.sourcing, stage:'extension', extension: { askedOn: now(), by: who(), note, resolvedOn: null } };
        const q = quoteId ? o.fabricQuotes.find(x => x.id === quoteId) : null;
        if (q) q.extensionAskedOn = now();
        /* planning can ask too — record the team that actually clicked */
        const team = PEOPLE.find(pp => pp.id === get().personId)?.role ?? 'design';
        log(o, `${team[0].toUpperCase()}${team.slice(1)} asked sourcing for an extension · ${note || 'no reason given'}`); }, 'Extension asked. Sourcing will go back to the mills.', 'warn');
    },
    extendQuote(orderId, quoteId, until) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); const q = o?.fabricQuotes.find(x => x.id === quoteId); if (!o || !q) return;
        q.blockValidUntil = until; q.extendedOn = now(); q.extensionAskedOn = null;
        log(o, `${db.vendors.find(v => v.id === q.vendorId)?.name} extended the hold to ${until.slice(0, 10)}`); }, 'Hold extended.');
    },
    sendBackToDesign(orderId) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; ensureSourcing(o);
        if (o.sourcing.extension) o.sourcing.extension.resolvedOn = now();
        o.sourcing.stage = 'design-choice'; o.sourcing.submittedOn = now();
        log(o, 'Holds extended — back with design to choose'); }, 'Back with design.');
    },
    /* Design can throw a mill out — the shade is wrong, the hand is wrong, the
       date is wrong. The reason stays on the option so sourcing is not guessing
       what to go back with; the last one out sends the whole thing back to them. */
    rejectFabricQuote(orderId, quoteId, reason) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; ensureSourcing(o);
        const q = o.fabricQuotes.find(x => x.id === quoteId); if (!q || q.selected) return;
        o.fabricQuotes = o.fabricQuotes.filter(x => x.id !== quoteId);
        const name = db.vendors.find(v => v.id === q.vendorId)?.name;
        if (o.fabricQuotes.length === 0) { o.sourcing.stage = 'vendors'; o.sourcing.submittedOn = null; o.sourcing.extension = null; }
        log(o, `Design rejected ${name} · ${reason || 'no reason given'}${o.fabricQuotes.length === 0 ? ' — nothing left, back to sourcing for more mills' : ''}`); },
        'Rejected. The reason is on the record for sourcing.', 'warn');
    },
    chooseFabricVendor(orderId, quoteId, rationale) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); const q = o?.fabricQuotes.find(x => x.id === quoteId); if (!o || !q) return;
        o.fabricQuotes.forEach(x => (x.selected = x.id === quoteId));
        o.fabricVendorId = q.vendorId;
        const metres = o.costing.consumption != null ? Math.ceil(o.costing.consumption * o.orderQty) : null;
        o.fabricMetres = metres != null ? Math.max(metres, q.moq) : null;
        o.costing.cpm = q.cpm;                                  // the COGS sheet's CPM is the quote we accepted
        o.status = 'Allocated';                                 // fabric settled; a factory still has to have the capacity
        o.sourcing = { ...(o.sourcing ?? { submittedOn: null, extension: null, fabricPo: null }), stage:'chosen' };
        log(o, `Design chose ${db.vendors.find(v => v.id === q.vendorId)?.name} at ₹${q.cpm}/m · ${o.fabricMetres} m${q.moq > (metres ?? 0) ? ` (MOQ ${q.moq} m)` : ''} · ${rationale || 'no rationale given'}`);
      }, 'Chosen. Sourcing raises the fabric PO next.');
    },
    /* the same undo on a requirement — only before the fabric PO goes out */
    unchooseFabricVendor(orderId) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; ensureSourcing(o);
        if (o.sourcing.fabricPo) return;
        o.fabricQuotes.forEach(q => (q.selected = false));
        o.fabricVendorId = null; o.fabricMetres = null; o.fabricBlocked = null;
        o.status = 'Quoting'; o.sourcing.stage = 'design-choice'; o.sourcing.submittedOn = o.sourcing.submittedOn ?? now();
        log(o, 'Design unchose the mill — the options are back on the table'); },
        'Unchosen — the options are back on the table.', 'warn');
    },
    raiseOrderFabricPo(orderId, metres) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); const q = o?.fabricQuotes.find(x => x.selected); if (!o || !q) return;
        ensureSourcing(o); if (o.sourcing.fabricPo) return;
        if (metres != null && metres > 0) { if (metres !== o.fabricMetres) log(o, `Design set the PO at ${metres} m (computed ${o.fabricMetres ?? '—'} m)`); o.fabricMetres = metres; }
        mintFabricPo(db, o, q);
      }, 'Fabric PO raised. Sourcing now gets the cloth in; a factory still needs the capacity.');
    },
    /* Design's yes on a bulk style is one click: this vendor, and the PO against it. */
    acceptQuoteAndRaisePo(orderId, quoteId, rationale, metresTyped) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); const q = o?.fabricQuotes.find(x => x.id === quoteId); if (!o || !q) return;
        ensureSourcing(o); if (o.sourcing.fabricPo) return;
        o.fabricQuotes.forEach(x => (x.selected = x.id === quoteId));
        o.fabricVendorId = q.vendorId;
        const metres = o.costing.consumption != null ? Math.ceil(o.costing.consumption * o.orderQty) : null;
        o.fabricMetres = metresTyped != null && metresTyped > 0 ? metresTyped : metres != null ? Math.max(metres, q.moq) : null;
        o.costing.cpm = q.cpm; if (o.status === 'Quoting' || o.status === 'Requirement') o.status = 'Quoting';
        if (o.sourcing.extension) o.sourcing.extension.resolvedOn = now();
        log(o, `Design chose ${db.vendors.find(v => v.id === q.vendorId)?.name} at ₹${q.cpm}/m · ${rationale || 'no rationale given'}`);
        mintFabricPo(db, o, q);
      }, 'Fabric PO raised — sourcing gets the cloth in; the row is on the fabric master.');
    },
    updateFabricQuote(orderId, quoteId, patch) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); const q = o?.fabricQuotes.find(x => x.id === quoteId); if (!o || !q || q.selected) return;
        Object.assign(q, patch); log(o, `Vendor terms updated · ${db.vendors.find(v => v.id === q.vendorId)?.name}`); }, 'Vendor updated.');
    },
    proposeFactory(orderId, vendorId, quotedCost, estimatedInhouse, note) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; o.factoryProposals = o.factoryProposals ?? [];
        o.factoryProposals.push({ id:`fp-${Date.now().toString(36)}`, vendorId, quotedCost, estimatedInhouse, note, proposedOn: now(), by: who(), decision: null });
        if (o.status === 'Requirement') o.status = 'Quoting';
        log(o, `Factory proposed to design · ${db.vendors.find(v => v.id === vendorId)?.name} at ₹${quotedCost}/pc, in-house by ${new Date(estimatedInhouse).toLocaleDateString('en-IN')}${note ? ` · ${note}` : ''}`); },
        'Proposal sent to design — they accept it, or send it back with a comment.');
    },
    decideFactory(orderId, proposalId, accepted, comment) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); const p = o?.factoryProposals?.find(x => x.id === proposalId); if (!o || !p) return;
        p.decision = { by: who(), on: now(), accepted, comment };
        log(o, accepted ? `Design accepted ${db.vendors.find(v => v.id === p.vendorId)?.name} at ₹${p.quotedCost}/pc${comment ? ` · ${comment}` : ''} — PO to raise` : `Design sent the proposal back · ${comment || 'no comment'}`); },
        accepted ? 'Accepted. Raise the PO to the factory from the same card.' : 'Sent back to production with your comment.', accepted ? 'ok' : 'warn');
    },
    raiseFactoryPo(orderId) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return;
        const p = [...(o.factoryProposals ?? [])].reverse().find(x => x.decision?.accepted); if (!p || o.poNo) return;
        const have = (label: string) => (db.attachments ?? []).some(a => a.kind === 'order' && a.subjectId === o.id && a.label === label);
        const docs = ['Tech pack', 'Job card', 'Trim card']; const sent = docs.filter(have); const missing = docs.filter(d => !have(d)); if (!o.bom.length) missing.push('BOM');
        o.vendorId = p.vendorId; o.poDate = now(); o.poNo = `PO #${15500 + db.orders.filter(x => x.poNo).length + 1}`; o.status = 'Open';
        o.finalFob = p.quotedCost; o.costingClosure.actual = now(); o.targetInhouse = o.targetInhouse; 
        o.merchant = o.merchant ?? MERCHANDISERS[db.orders.filter(x => x.status === 'Open').length % 3];
        o.milestones = buildMilestones(o.category as GarmentCategory, o.poDate);
        if (!o.materials?.length) o.materials = defaultMaterials(o);
        if (!o.sampleVendorId) o.sampleVendorId = p.vendorId;
        o.factoryPo = { raisedOn: now(), by: who(), docsSent: sent.concat(o.bom.length ? ['BOM'] : []), docsMissing: missing };
        o.fabricSupply = o.fabricSupply ?? { boughtOn: null, sentToFactoryOn: null, metresSent: null, receipt: null };
        log(o, `PO raised to ${db.vendors.find(v => v.id === p.vendorId)?.name} · ₹${p.quotedCost}/pc · TNA generated (${o.milestones.length} steps) · sent with ${sent.concat(o.bom.length ? ['BOM'] : []).join(', ') || 'no documents'}${missing.length ? ` · still owed: ${missing.join(', ')}` : ''}`); },
        'PO raised. The factory has it, with whatever documents were on the record; sourcing sees the fabric to buy.');
    },
    saveFabricDetails(orderId, d) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return;
        o.fabricVendorId = d.fabricVendorId; o.vendorFabricCode = d.vendorFabricCode; o.enigmaCode = d.enigmaCode; o.costing.cpm = d.cpm; o.fabricBlocked = d.fabricBlocked; o.costing.consumption = d.consumption;
        if (d.consumption != null) o.fabricMetres = Math.ceil(d.consumption * o.orderQty);
        o.fabricSupply = o.fabricSupply ?? { boughtOn: null, sentToFactoryOn: null, metresSent: null, receipt: null };
        log(o, `Fabric details · ${db.vendors.find(v => v.id === d.fabricVendorId)?.name ?? 'mill to decide'}${d.enigmaCode ? ` · ${d.enigmaCode}` : ''}${d.cpm != null ? ` · ₹${d.cpm}/m` : ''}`); }, 'Fabric details saved.');
    },
    markFabricBought(orderId) { touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; o.fabricSupply = { ...(o.fabricSupply ?? { sentToFactoryOn: null, metresSent: null, receipt: null }), boughtOn: now() }; o.fabricReady = true; log(o, 'Fabric bought — on its way from the mill'); }, 'Fabric marked bought. Next: send it to the factory.'); },
    markFabricSent(orderId, metres) { touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; o.fabricSupply = { ...(o.fabricSupply ?? { boughtOn: now(), receipt: null }), boughtOn: o.fabricSupply?.boughtOn ?? now(), sentToFactoryOn: now(), metresSent: metres ?? o.fabricMetres ?? null, receipt: o.fabricSupply?.receipt ?? null }; log(o, `Fabric sent to the factory · ${metres ?? o.fabricMetres ?? '—'} m`); }, 'Sent. The factory confirms what lands.'); },
    confirmFabricReceipt(orderId, metresOk, metresDamaged, note) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; o.fabricSupply = { ...(o.fabricSupply ?? { boughtOn: now(), sentToFactoryOn: now(), metresSent: null }), receipt: { on: now(), by: who(), metresOk, metresDamaged, note } };
        const fab = (o.materials ?? []).find(m => o.bom[m.bomIndex]?.kind === 'fabric'); if (fab) { fab.receivedOn = now(); fab.checked = 'ok'; }
        const ms = o.milestones.find(x => x.key === 'Fabric ETA'); if (ms && !ms.actual) ms.actual = now();
        const need = o.fabricMetres ?? 0; const short = need - metresOk;
        log(o, `Factory confirmed fabric · ${metresOk} m usable${metresDamaged ? `, ${metresDamaged} m damaged` : ''}${need && short > 0 ? ` · ${short} m short of the ${need} m needed` : ''}${note ? ` · ${note}` : ''}`); },
        'Receipt recorded on the order.');
    },
    askCutRatio(orderId, reason, kind = 'ratio', proposedBreakup = null, trigger = 'fabric-short') {
      const role = get().role === 'merchandiser' ? 'merchandiser' : 'production';
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; o.cutRatios = o.cutRatios ?? [];
        o.cutRatios.push({ askedOn: now(), by: who(), askedByRole: role, kind, trigger, reason, originalBreakup: o.sizeBreakup.map(x => ({ ...x })), proposedBreakup, given: null, sentToFactoryOn: null });
        log(o, kind === 'cut-short' ? `${role === 'merchandiser' ? 'Factory' : 'Production'} proposed to cut short · ${proposedBreakup?.reduce((a, x) => a + x.qty, 0) ?? '—'} pcs instead of ${o.sizeBreakup.reduce((a, x) => a + x.qty, 0)} · ${reason}` : `${role === 'merchandiser' ? 'Factory' : 'Production'} asked design for a modified ratio · ${reason}`); },
        kind === 'cut-short' ? 'Cut-short proposed. Design approves it, or changes the sizes.' : 'Design has the ask on their Today.');
    },
    giveCutRatio(orderId, breakup) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); const cr = [...(o?.cutRatios ?? [])].reverse().find(x => !x.given); if (!o || !cr) return;
        cr.given = { on: now(), by: who(), breakup }; o.sizeBreakup = breakup.map(x => ({ ...x })); o.cutQty = breakup.reduce((a, x) => a + x.qty, 0);
        /* design's answer is the factory's: no one sends it on (12 Nov 2026) */
        cr.sentToFactoryOn = now();
        log(o, `${cr.kind === 'cut-short' ? 'Cut-short' : 'Cut ratio'} ${cr.proposedBreakup && JSON.stringify(cr.proposedBreakup) === JSON.stringify(breakup) ? 'approved' : 'given'} by design · ${o.cutQty} pcs · ${breakup.filter(x => x.qty).map(x => `${x.size}:${x.qty}`).join(' ')}`); },
        'New cut ratio on the order. The factory sees it at once.');
    },
    reviseCutRatio(orderId, breakup) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); const cr = [...(o?.cutRatios ?? [])].reverse().find(x => x.given); if (!o || !cr || !cr.given) return;
        cr.given = { on: now(), by: who(), breakup }; o.sizeBreakup = breakup.map(x => ({ ...x })); o.cutQty = breakup.reduce((a, x) => a + x.qty, 0);
        cr.sentToFactoryOn = now();
        log(o, `Cut ratio changed by design · ${o.cutQty} pcs · ${breakup.filter(x => x.qty).map(x => `${x.size}:${x.qty}`).join(' ')}`); },
        'Cut ratio changed. The factory sees it at once.');
    },
    sendCutRatio(orderId) { touch(db => { const o = db.orders.find(x => x.id === orderId); const cr = [...(o?.cutRatios ?? [])].reverse().find(x => x.given && !x.sentToFactoryOn); if (!o || !cr) return; cr.sentToFactoryOn = now(); log(o, 'Cut ratio sent to the factory'); }, 'The factory has the new ratio.'); },
    allocateFactory(orderId, factoryId, rationale) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return;
        /* a nominated fabric must be on order first: allocating earlier gave the
           factory a date nothing backs, and left the fabric PO unreachable */
        if (o.fabricNominated && o.sourcing?.stage !== 'po-raised') return;
        /* PO numbers come off the count of orders that already have one — the
           order count does not change on allocation, so it minted duplicates */
        o.vendorId = factoryId; o.poDate = now(); o.poNo = `PO #${15500 + db.orders.filter(x => x.poNo).length + 1}`; o.status = 'Open';
        o.merchant = MERCHANDISERS[db.orders.filter(x => x.status === 'Open').length % 3];
        o.milestones = buildMilestones(o.category as GarmentCategory, o.poDate);
        if (!o.materials?.length) o.materials = defaultMaterials(o);
        if (!o.sampleVendorId) o.sampleVendorId = factoryId;
        log(o, `Allocated to ${db.vendors.find(v => v.id === factoryId)?.name} on capacity · ${rationale || 'no rationale given'} · TNA generated (${o.milestones.length} steps)`);
      }, 'Factory allocated on capacity. PO raised and the TNA generated from the category template.');
    },
    convertBlock(id) { touch(db => { const b = db.blocks.find(x => x.id === id); if (b) b.status = 'converted'; }, 'Block converted to a PO.'); },
    releaseBlock(id) { touch(db => { const b = db.blocks.find(x => x.id === id); if (b) b.status = 'released'; }, 'Block released — the mill is told it is free.', 'warn'); },
    reviewCoreStock(fabricId, status, note, backOn) {
      touch(db => { const f = db.fabrics.find(x => x.id === fabricId); if (!f) return; f.supply = { status, reviewedOn: now(), by: who(), note, backOn }; },
        status === 'ok' ? (get().db.fabrics.find(x => x.id === fabricId)?.onHold ? 'Reviewed — back in stock. Design can switch it back on for the stores.' : 'Reviewed — in stock, nothing to do.')
        : status === 'delayed' ? 'Reviewed — delayed past the committed date. Escalated to planning and design on the fabric record.' : 'Reviewed — run out at the supplier. Escalated to planning and design on the fabric record.', status === 'ok' ? 'ok' : 'warn');
    },
    renameFabric(fabricId, newName, note) {
      touch(db => { const f = db.fabrics.find(x => x.id === fabricId); if (!f || !newName.trim() || newName.trim() === f.name) return;
        f.nameHistory = [...(f.nameHistory ?? []), { name: f.name, until: now(), by: who(), note }];
        f.name = newName.trim(); },
        'Renamed. The code is the same fabric; the old name stays on the record, so the numbers stay one line.');
    },
    updateFabricInfo(fabricId, patch) {
      touch(db => { const f = db.fabrics.find(x => x.id === fabricId); if (!f) return;
        if (patch.name && patch.name.trim() !== f.name) { f.nameHistory = [...(f.nameHistory ?? []), { name: f.name, until: now(), by: who(), note: 'edited in fabric info' }]; f.name = patch.name.trim(); }
        const { name: _n, ...rest } = patch; Object.assign(f, rest);
        if (patch.inventory) f.thresholdMetres = patch.inventory.thresholdMetres; }, 'Saved — Enigma keeps the same fields; this is what goes there.');
    },
    adjustFabricStock(fabricId, metres, reason, desc, bin) {
      touch(db => { const f = db.fabrics.find(x => x.id === fabricId); if (!f || !metres) return;
        f.stockMetres = Math.max(0, Math.round((f.stockMetres + metres) * 100) / 100);
        f.transactions = [{ on: now(), orderNo: null, poId: null, type: 'ADJUSTMENT', by: who(), warehouse: f.inventory?.warehouse ?? 'Dadar unit', bin, reason, desc: desc || null, metres }, ...(f.transactions ?? [])]; },
        `${metres > 0 ? '+' : ''}${metres} m — on the shelf and in the transaction log with the reason.`);
    },
    pauseFabric(fabricId, note) { touch(db => { const f = db.fabrics.find(x => x.id === fabricId); if (f) f.paused = { at: now(), by: who(), note }; },
      'Paused — no store or the website can offer it until design resumes it. The reason is on the record.', 'warn'); },
    resumeFabric(fabricId) { touch(db => { const f = db.fabrics.find(x => x.id === fabricId); if (f) f.paused = null; }, 'Resumed — back in the book and orderable again.'); },
    setFabricHold(fabricId, hold) { touch(db => { const f = db.fabrics.find(x => x.id === fabricId); if (f) f.onHold = hold; }, hold ? 'Inactive: off Shopify and the stores.' : 'Active: back on sale.'); },
    raiseFabricPo(fabricId, metres) { touch(db => { const f = db.fabrics.find(x => x.id === fabricId); if (!f) return; f.incomingMetres = (f.incomingMetres ?? 0) + metres;
        const v = db.vendors.find(x => x.id === f.vendorId); db.fabricPos = db.fabricPos ?? [];
        db.fabricPos.unshift({ id:`fpo-${Date.now().toString(36)}`, poNo:`FPO-${7100 + db.fabricPos.length}`, fabricId, vendorId: f.vendorId, metres, raisedOn: now(), source: f.international ? 'manual' : 'auto', expectedOn: iso(addDays(TODAY, v?.leadDays ?? 14)), vendorConfirmedOn: null, vendorConfirmedBy: null, remark: '', receivedOn: null }); }, `PO for ${metres} m raised — now counting as incoming cover until the GRN lands.`); },

    /* The accepted quote is the price of record. Costing may still refine the
       consumption — which re-derives the metres while no PO is out — but it may
       not overwrite a rate a mill gave us, or two screens quote different prices. */
    updateCosting(orderId, patch) { touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return;
      const q = o.fabricQuotes.find(x => x.selected);
      const p = q ? { ...patch, cpm: q.cpm } : patch;
      Object.assign(o.costing, p);
      if (q && o.sourcing?.stage !== 'po-raised' && p.consumption != null) o.fabricMetres = Math.max(Math.ceil(p.consumption * o.orderQty), q.moq);
      log(o, `Costing updated · ${Object.keys(p).join(', ')}${q && patch.cpm != null && patch.cpm !== q.cpm ? ` · rate held at the quoted ₹${q.cpm}/m` : ''}`); },
      'Costing saved.'); },

    /* ---------- everyone ---------- */
    addConcept(i) {
      const id = i.id ?? `cn-${Date.now().toString(36)}`;
      touch(db => { db.concepts = db.concepts ?? []; db.concepts.unshift({ id, name: i.name, kind: i.kind, brief: i.brief, raisedBy: who(), raisedOn: now(), spec: i.spec, baseFabricId: i.baseFabricId, book: i.book ?? null, targetMonth: i.targetMonth ?? null, washed: !!i.washed, fabricId: null, blockId: null, fabricPo: null, factoryId: null, patSentOn: null, rounds: [], sampling: 'pending', samplingDecided: null, approvalSentOn: null, approvalBy: null,
        enigma: { template: null, consumptionBase: null, consumptionBuffer: null, options: [], configuredOn: null, by: null }, naming: { oldName: i.name, newName: null, mrp: null, setOn: null }, liveOn: null }); }, 'Concept logged — with the why, for once.');
      return id;
    },
    conceptChooseFabric(id, pick) {
      touch(db => { const c = db.concepts.find(x => x.id === id); if (!c) return;
        let f = 'fabricId' in pick ? db.fabrics.find(x => x.id === pick.fabricId) : undefined;
        if (!f && !('fabricId' in pick)) {
          const v = db.vendors.find(x => x.id === pick.vendorId);
          f = { id:`fab-${Date.now().toString(36)}`, code:`NO${(v?.name ?? 'XX').slice(0, 2).toUpperCase()}${pick.name.replace(/[^A-Za-z]/g, '').slice(0, 6).toUpperCase().padEnd(6, 'X')}-${1600 + db.fabrics.length}`, name: pick.name, bucket:'NON_CORE', family: /linen/i.test(pick.composition) ? 'Linen' : 'Poplin', vendorId: pick.vendorId, international: v?.kind === 'International mill',
            stockMetres: 0, reservedMetres: 0, thresholdMetres: v?.kind === 'International mill' ? 3 : 7, incomingMetres: 0, millAvailable: null, millStockMetres: null, millReportedAt: null, onHold: true, paused: null, weeklySalesShirts: Array(12).fill(0),
            vendorCode: pick.vendorCode, composition: pick.composition, widthIn: pick.widthIn, cpm: pick.cpm, mrp: null, swatchBook: pick.book };
          db.fabrics.push(f);
        }
        if (!f) return; f.onHold = true; c.fabricId = f.id; },
        'Fabric on the concept — hidden from stores until it goes live. Next: block it at the vendor.');
    },
    /* ONE vendor against a concept — the same rule as a request's option. A
       second "add" while one is live replaces it; the old one stays on the
       record as withdrawn, so the history is not lost. */
    conceptAddFabricOption(id, o) {
      touch(db => { const c = db.concepts.find(x => x.id === id); if (!c || c.fabricPo) return;
        (c.fabricOptions ?? []).filter(x => !x.rejected && !x.selected).forEach(x => (x.rejected = { by: who(), on: now(), reason:'replaced by sourcing' }));
        c.fabricOptions = [...(c.fabricOptions ?? []), { ...o, id:`cfo-${Date.now().toString(36)}-${(c.fabricOptions ?? []).length}`, selected: false, chosenBy: null, chosenOn: null, rationale:'', rejected: null, extensionAsked: null }]; },
        'Vendor put against the concept.');
    },
    conceptUpdateFabricOption(id, optionId, patch) {
      touch(db => { const o = (db.concepts.find(x => x.id === id)?.fabricOptions ?? []).find(x => x.id === optionId); if (!o || o.selected) return;
        Object.assign(o, patch); }, 'Vendor updated.');
    },
    /* design's third answer on a concept: not this mill, and here is why */
    conceptRejectFabricOption(id, optionId, reason) {
      touch(db => { const c = db.concepts.find(x => x.id === id); if (!c) return;
        const o = (c.fabricOptions ?? []).find(x => x.id === optionId); if (!o || o.selected) return;
        o.rejected = { by: who(), on: now(), reason }; o.extensionAsked = null;
        const live = (c.fabricOptions ?? []).filter(x => !x.rejected);
        if (live.length === 0) { c.optionsSentOn = null; if (c.optionsExtension) c.optionsExtension.resolvedOn = now(); } },   // nothing left — back to sourcing for another
        'Rejected — the reason is on the record for sourcing.', 'warn');
    },
    /* the mill will not hold, or sourcing wants a different vendor: the current
       one is withdrawn (kept as history) and the concept goes back to "add vendor" */
    conceptRemoveFabricOption(id, optionId) {
      touch(db => { const c = db.concepts.find(x => x.id === id); if (!c) return;
        const o = (c.fabricOptions ?? []).find(x => x.id === optionId); if (!o || o.selected) return;
        o.rejected = { by: who(), on: now(), reason:'withdrawn by sourcing — the mill would not hold' }; o.extensionAsked = null;
        if (c.optionsExtension) c.optionsExtension.resolvedOn = now();
        c.optionsSentOn = null; }, 'Vendor withdrawn — the concept is back with you to fill.', 'warn');
    },
    conceptSendOptionsToDesign(id) {
      touch(db => { const c = db.concepts.find(x => x.id === id); if (!c || !(c.fabricOptions ?? []).length) return;
        c.optionsSentOn = now(); },
        'Sent to design — the shade and the price are their call.');
    },
    /* Design's pick becomes the concept's fabric: an existing master row, or a
       new one minted from the mill's swatch with its price already on it. */
    conceptChooseFabricOption(id, optionId, rationale) {
      touch(db => { const c = db.concepts.find(x => x.id === id); if (!c) return;
        const opt = (c.fabricOptions ?? []).find(x => x.id === optionId); if (!opt) return;
        (c.fabricOptions ?? []).forEach(x => (x.selected = x.id === optionId));
        let f = opt.fabricId ? db.fabrics.find(x => x.id === opt.fabricId) : undefined;
        if (!f) {
          const v = db.vendors.find(x => x.id === opt.vendorId);
          f = { id:`fab-${Date.now().toString(36)}`, code:`NO${(v?.name ?? 'XX').slice(0, 2).toUpperCase()}${opt.name.replace(/[^A-Za-z]/g, '').slice(0, 6).toUpperCase().padEnd(6, 'X')}-${1600 + db.fabrics.length}`, name: opt.name, bucket:'NON_CORE', family: /linen/i.test(opt.composition) ? 'Linen' : 'Poplin', vendorId: opt.vendorId, international: v?.kind === 'International mill',
            stockMetres: 0, reservedMetres: 0, thresholdMetres: v?.kind === 'International mill' ? 3 : 7, incomingMetres: 0, millAvailable: null, millStockMetres: null, millReportedAt: null, onHold: true, paused: null, weeklySalesShirts: Array(12).fill(0),
            vendorCode: opt.vendorCode, composition: opt.composition, widthIn: opt.widthIn, cpm: opt.cpm, mrp: null, swatchBook: opt.book,
            attrs: { washed: !!c.washed, washShrinkagePct: null } };
          db.fabrics.push(f);
        }
        f.onHold = true; f.cpm = f.cpm ?? opt.cpm; c.fabricId = f.id;
        opt.chosenBy = who(); opt.chosenOn = now(); opt.rationale = rationale; },
        'Chosen. Sourcing blocks the metres at that mill next.');
    },
    /* Design changes its mind — allowed right up to the moment metres are
       committed. After a block or a PO there is money on the table, so the
       record says no and the conversation happens with sourcing instead. */
    conceptUnchooseFabric(id) {
      touch(db => { const c = db.concepts.find(x => x.id === id); if (!c) return;
        if (c.fabricPo || c.blockId) return;
        (c.fabricOptions ?? []).forEach(o => { o.selected = false; o.chosenBy = null; o.chosenOn = null; o.rationale = ''; });
        c.fabricId = null; if (!c.optionsSentOn) c.optionsSentOn = now(); },
        'Unchosen — the offers are back on the table.', 'warn');
    },
    conceptAskOptionExtension(id, note, optionId) {
      touch(db => { const c = db.concepts.find(x => x.id === id); if (!c) return;
        c.optionsExtension = { askedOn: now(), by: who(), note, resolvedOn: null };
        const o = optionId ? (c.fabricOptions ?? []).find(x => x.id === optionId) : null;
        if (o) o.extensionAsked = { by: who(), on: now() }; },
        'Extension asked. Sourcing will go back to the mills.', 'warn');
    },
    conceptExtendOption(id, optionId, until) {
      touch(db => { const c = db.concepts.find(x => x.id === id); const o = (c?.fabricOptions ?? []).find(x => x.id === optionId); if (!c || !o) return;
        o.holdUntil = until; o.extensionAsked = null; }, 'Hold extended.');
    },
    conceptSendOptionsBack(id) {
      touch(db => { const c = db.concepts.find(x => x.id === id); if (!c) return;
        if (c.optionsExtension) c.optionsExtension.resolvedOn = now();
        (c.fabricOptions ?? []).forEach(x => (x.extensionAsked = null));
        c.optionsSentOn = now(); }, 'Back with design.');
    },
    priceFabric(fabricId, cpm, vendorCode) { touch(db => { const f = db.fabrics.find(x => x.id === fabricId); if (f) { f.cpm = cpm; if (vendorCode) f.vendorCode = vendorCode; } }, 'Priced — the Fabric Ordering sheet\'s empty price column, filled where the fabric lives.'); },
    conceptBlockFabric(id, metres, via) {
      touch(db => { const c = db.concepts.find(x => x.id === id); const f = c?.fabricId ? db.fabrics.find(x => x.id === c.fabricId) : null; if (!c || !f) return;
        const v = db.vendors.find(x => x.id === f.vendorId); const agreed = now();
        const b = { id:`blk-${Date.now().toString(36)}`, fabricName: `${f.name}${f.vendorCode ? ` · ${f.vendorCode}` : ''}`, vendorId: f.vendorId, metres, agreedOn: agreed, expiresOn: new Date(new Date(agreed).getTime() + (v?.blockWindowDays ?? 60) * 864e5).toISOString(), via, status:'held' as const };
        db.blocks.unshift(b); c.blockId = b.id; },
        'Blocked — one record, with a countdown, instead of three copies of the block sheet.');
    },
    /* Design raises it, and it lands everywhere it has to land: on the concept,
       on the fabric master as a real PO row sourcing can chase and the warehouse
       can receive, and as incoming metres on the fabric itself. One click, no
       re-typing the vendor, the article, the rate or the date into a second sheet. */
    conceptRaiseFabricPo(id, metres) {
      touch(db => { const c = db.concepts.find(x => x.id === id); const f = c?.fabricId ? db.fabrics.find(x => x.id === c.fabricId) : null; if (!c || !f) return;
        if (c.fabricPo) return;
        db.fabricPos = db.fabricPos ?? [];
        const v = db.vendors.find(x => x.id === f.vendorId);
        const chosen = (c.fabricOptions ?? []).find(o => o.selected);
        const poNo = `FPO-${7100 + db.fabricPos.length}`;
        db.fabricPos.unshift({ id:`fpo-${Date.now().toString(36)}`, poNo, fabricId: f.id, vendorId: f.vendorId, metres,
          raisedOn: now(), source:'manual',                       // a person decided this one, not the Enigma threshold
          expectedOn: iso(addDays(TODAY, chosen?.leadDays ?? v?.leadDays ?? 14)),
          vendorConfirmedOn: null, vendorConfirmedBy: null,
          remark: `New fabric · concept "${c.name}" · chosen by ${chosen?.chosenBy ?? 'design'}${f.cpm ? ` at ₹${f.cpm}/m` : ''}${f.vendorCode ? ` · article ${f.vendorCode}` : ''}`,
          receivedOn: null });
        c.fabricPo = { on: now(), metres }; f.incomingMetres = (f.incomingMetres ?? 0) + metres;
        const b = c.blockId ? db.blocks.find(x => x.id === c.blockId) : null; if (b && b.status === 'held') b.status = 'converted'; },
        `Fabric PO raised — it is on the fabric master for sourcing to chase, and the metres count as incoming.`);
    },
    /* Design's yes on a concept is one click: this vendor, and the PO against it.
       The fabric joins the master with the mill's terms; the PO lands there too. */
    conceptAcceptAndRaisePo(id, optionId, metres, rationale) {
      touch(db => { const c = db.concepts.find(x => x.id === id); if (!c || c.fabricPo) return;
        const opt = (c.fabricOptions ?? []).find(x => x.id === optionId); if (!opt || opt.rejected) return;
        (c.fabricOptions ?? []).forEach(x => (x.selected = x.id === optionId));
        const v = db.vendors.find(x => x.id === opt.vendorId);
        let f = opt.fabricId ? db.fabrics.find(x => x.id === opt.fabricId) : undefined;
        if (!f) {
          f = { id:`fab-${Date.now().toString(36)}`, code:`NO${(v?.name ?? 'XX').slice(0, 2).toUpperCase()}${opt.name.replace(/[^A-Za-z]/g, '').slice(0, 6).toUpperCase().padEnd(6, 'X')}-${1600 + db.fabrics.length}`,
            name: opt.name, bucket:'NON_CORE', family: /linen/i.test(opt.composition) ? 'Linen' : /oxford/i.test(opt.name) ? 'Oxford' : /twill|herringbone/i.test(opt.name) ? 'Twill' : /check/i.test(opt.name) ? 'Checks' : 'Poplin',
            vendorId: opt.vendorId, international: v?.kind === 'International mill',
            stockMetres: 0, reservedMetres: 0, thresholdMetres: v?.kind === 'International mill' ? 3 : 7, incomingMetres: 0,
            millAvailable: null, millStockMetres: null, millReportedAt: null, onHold: true, paused: null, weeklySalesShirts: Array(12).fill(0),
            vendorCode: opt.vendorCode, composition: opt.composition, widthIn: opt.widthIn, cpm: opt.cpm, mrp: null, swatchBook: opt.book };
          db.fabrics.push(f);
        }
        f.cpm = f.cpm ?? opt.cpm; c.fabricId = f.id; opt.fabricId = f.id;
        /* washed is said on the requirement; the fabric carries it, and the shrinkage waits for receiving */
        if (c.washed) f.attrs = { ...(f.attrs ?? {}), washed: true, washShrinkagePct: f.attrs?.washShrinkagePct ?? null };
        opt.chosenBy = who(); opt.chosenOn = now(); opt.rationale = rationale;
        db.fabricPos = db.fabricPos ?? [];
        const poNo = `FPO-${7100 + db.fabricPos.length}`;
        db.fabricPos.unshift({ id:`fpo-${Date.now().toString(36)}`, poNo, fabricId: f.id, vendorId: f.vendorId, metres, raisedOn: now(), source:'manual',
          expectedOn: iso(addDays(TODAY, opt.leadDays ?? v?.leadDays ?? 14)), vendorConfirmedOn: null, vendorConfirmedBy: null,
          remark: `New fabric · concept "${c.name}" · chosen by ${who()} at ₹${opt.cpm}/m${opt.vendorCode ? ` · article ${opt.vendorCode}` : ''}`, receivedOn: null });
        c.fabricPo = { on: now(), metres }; f.incomingMetres = (f.incomingMetres ?? 0) + metres;
        if (c.optionsExtension) c.optionsExtension.resolvedOn = now(); },
        `Fabric PO ${'raised'} — on the fabric master for sourcing to chase; the metres count as incoming.`);
    },
    /* One fabric, one design: in MTM a fabric carries one PRODUCT CODE (BOM-SHI-xx-nnnn);
       sleeve, collar and the rest are chosen on the order sheet, not as separate designs. */
    conceptAddDesign(id, d) {
      touch(db => { const c = db.concepts.find(x => x.id === id); if (!c || (c.designs ?? []).length) return;
        const seq = 4200 + db.concepts.reduce((a, x) => a + (x.designs?.length ?? 0), 0);
        c.designs = [...(c.designs ?? []), { id:`dsn-${Date.now().toString(36)}-${seq}`, code:`BOM-SHI-${d.category === 'Formal' ? 'FM' : 'CS'}-${seq}`, name: d.name.trim(), finalName: null, style: d.style ?? null, category: d.category, mrp: d.mrp, cost: d.cost ?? null, productType: d.productType ?? 'CUSTOM_DESIGN', weightGrams: d.weightGrams ?? null, region: d.region ?? 'IND', stockMode: d.stockMode ?? 'track-quantity', status: d.status ?? 'ACTIVE', salesChannel: d.salesChannel ?? null, discountedPrice: d.discountedPrice ?? null, media: d.media ?? [], sizes: d.sizes ?? ['36', '38', '40', '42', '44', '46'], variants: d.variants ?? (d.sizes ?? ['36', '38', '40', '42', '44', '46']).map(sz => ({ size: sz, price: d.mrp, discountedPrice: d.discountedPrice ?? null, sku: `BOM-SHI-${d.category === 'Formal' ? 'FM' : 'CS'}-${seq}-${sz}` })), description: d.description ?? null, buzzwords: d.buzzwords ?? null, enigmaOn: null, liveOn: null, setOn: now(), by: who() }]; },
        'Design added — the fabric\u2019s product code is minted.');
    },
    conceptUpdateDesign(id, designId, patch) {
      touch(db => { const d = (db.concepts.find(x => x.id === id)?.designs ?? []).find(x => x.id === designId); if (!d) return;
        /* a later rename keeps the old final name on the record, the way the fabric master does */
        if (patch.finalName !== undefined && d.finalName && patch.finalName !== d.finalName) d.nameHistory = [...(d.nameHistory ?? []), { name: d.finalName, until: now(), by: who(), note: 'renamed' }];
        Object.assign(d, patch);
        /* already in Enigma: the change goes straight there — design changes a price whenever it likes */
        if (d.enigmaOn) d.enigmaSyncedOn = now(); },
      (() => { const d0 = (get().db.concepts.find(x => x.id === id)?.designs ?? []).find(x => x.id === designId); return d0?.enigmaOn ? 'Design updated — and pushed to Enigma: price, variants and name are current there.' : 'Design updated.'; })());
    },
    pushDesignToEnigma(id, designId) {
      const d0 = (get().db.concepts.find(x => x.id === id)?.designs ?? []).find(x => x.id === designId);
      touch(db => { const d = (db.concepts.find(x => x.id === id)?.designs ?? []).find(x => x.id === designId); if (!d || d.enigmaOn) return; d.enigmaOn = now(); d.enigmaBy = who(); },
        d0 ? `Pushed to Enigma — ${d0.code} is now a design row there, with its name, MRP and attributes.` : 'Pushed to Enigma.');
    },
    conceptDesignFlag(id, designId, flag, on) {
      touch(db => { const d = (db.concepts.find(x => x.id === id)?.designs ?? []).find(x => x.id === designId); if (!d) return;
        if (flag === 'enigma') d.enigmaOn = on ? now() : null; else d.liveOn = on ? now() : null; },
        flag === 'enigma' ? (on ? 'Set up in Enigma — recorded on the design.' : 'Enigma flag cleared.') : (on ? 'Design live in POS.' : 'Design taken down.'));
    },
    conceptRemoveDesign(id, designId) {
      touch(db => { const c = db.concepts.find(x => x.id === id); if (!c) return; c.designs = (c.designs ?? []).filter(x => x.id !== designId); }, 'Design removed.', 'warn');
    },
    conceptSetEnigmaFlags(id, f) {
      touch(db => { const c = db.concepts.find(x => x.id === id); if (!c) return; c.enigma.largeCheck = f.largeCheck; c.enigma.compositionFamily = f.compositionFamily; },
        'Saved. A large check raises consumption in the BOM; the family is what the website filters by.');
    },
    conceptSwatch(id, step) {
      touch(db => { const c = db.concepts.find(x => x.id === id); if (!c) return;
        c.swatch = c.swatch ?? { inwardOn: null, handoverOn: null, priority: false, cutOn: null, stickerOn: null, dispatchedOn: null, photosOn: null, storesToldOn: null };
        const k = ({ inward:'inwardOn', handover:'handoverOn', cut:'cutOn', sticker:'stickerOn', dispatched:'dispatchedOn', photos:'photosOn', storesTold:'storesToldOn' } as const)[step];
        if (!c.swatch[k]) { c.swatch[k] = now(); c.swatch.by = { ...(c.swatch.by ?? {}), [step]: who() }; }
        /* the tracker's per-store columns: one dispatch row a store, received when the store taps it */
        if (step === 'dispatched' && c.fabricId && !db.swatchDispatches.some(x => x.fabricId === c.fabricId)) STORES.forEach(st => db.swatchDispatches.push({ id:`sw-${Date.now().toString(36)}-${st.id}`, fabricId: c.fabricId!, storeId: st.id, dispatchedOn: now(), confirmedOn: null })); },
        ({ inward:'Bulk inwarded at the warehouse.', handover:'Handed to the swatch team.', cut:'Swatches cut — 25 × 25, ready for dispatch.', sticker:'Sticker page printed — the tracker\u2019s empty column, filled.', dispatched:'Swatches with shipping — one dispatch row per store.', photos:'Photos shared — design can see they have gone.', storesTold:'Stores told to display it.' } as const)[step]);
    },
    dispatchSwatch(fabricId, storeIds, trackingNo, qty) {
      touch(db => { storeIds.forEach(sid => { const d = db.swatchDispatches.find(x => x.fabricId === fabricId && x.storeId === sid);
        if (d) { if (trackingNo) d.trackingNo = trackingNo; if (qty?.[sid]) d.qty = qty[sid]; return; }
        db.swatchDispatches.push({ id:`sw-${Date.now().toString(36)}-${sid}`, fabricId, storeId: sid, dispatchedOn: now(), confirmedOn: null, trackingNo: trackingNo || null, dispatchedBy: who(), qty: qty?.[sid] ?? 1 }); });
        /* every store dispatched: the desk's Dispatched step ticks itself */
        const c = db.concepts.find(x => x.fabricId === fabricId); if (c && c.swatch && !c.swatch.dispatchedOn && STORES.every(st => db.swatchDispatches.some(x => x.fabricId === fabricId && x.storeId === st.id))) { c.swatch.dispatchedOn = now(); c.swatch.by = { ...(c.swatch.by ?? {}), dispatched: who() }; } },
        `Dispatched to ${storeIds.length} store${storeIds.length === 1 ? '' : 's'}: each store marks it received in RetailOS.`);
    },
    conceptSwatchPriority(id, priority) {
      touch(db => { const c = db.concepts.find(x => x.id === id); if (!c) return;
        c.swatch = c.swatch ?? { inwardOn: null, handoverOn: null, priority: false, cutOn: null, stickerOn: null, dispatchedOn: null, photosOn: null, storesToldOn: null }; c.swatch.priority = priority; },
        priority ? 'Marked priority — cut this one first.' : 'Priority cleared.');
    },
    conceptOnline(id, step) {
      touch(db => { const c = db.concepts.find(x => x.id === id); if (!c) return;
        c.online = c.online ?? { photosOn: null, videoOn: null, postOn: null, liveOn: null };
        const k = ({ photos:'photosOn', video:'videoOn', post:'postOn', live:'liveOn' } as const)[step]; if (!c.online[k]) c.online[k] = now(); },
        ({ photos:'Swatch photography done.', video:'Video done.', post:'Post-production done — the PDP is ready.', live:'Live online.' } as const)[step]);
    },
    setSourcingMode(orderId, mode, supplierVendorId, note) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return;
        o.sourcingMode = mode; o.fabricNominated = mode === 'bsc-buys';
        o.fobNomination = mode === 'fob-nominated' ? { supplierVendorId: supplierVendorId ?? o.fobNomination?.supplierVendorId ?? '', emailedOn: o.fobNomination?.emailedOn ?? null, by: o.fobNomination?.by ?? null, note: note ?? o.fobNomination?.note ?? '' } : null;
        log(o, `Sourcing mode · ${mode === 'bsc-buys' ? 'BSC buys the cloth' : mode === 'fob-nominated' ? `FOB — vendor buys from ${db.vendors.find(v => v.id === supplierVendorId)?.name ?? 'the nominated supplier'}` : 'vendor sources its own cloth'}`); },
        'Saved.');
    },
    markFobEmailed(orderId) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o || !o.fobNomination) return;
        o.fobNomination.emailedOn = now(); o.fobNomination.by = who();
        log(o, `Supplier nomination emailed to the vendor · buy from ${db.vendors.find(v => v.id === o.fobNomination!.supplierVendorId)?.name ?? 'the named supplier'}`); },
        'Nomination emailed — the vendor buys from that supplier; it is on the record.');
    },
    conceptSendPat(id, factoryId) { touch(db => { const c = db.concepts.find(x => x.id === id); if (c) { c.factoryId = factoryId; c.patSentOn = now(); } }, 'Sample and PAT file handed to the factory — logged.'); },
    conceptSubmitSample(id, gate) { touch(db => { const c = db.concepts.find(x => x.id === id); if (!c) return; const n = c.rounds.filter(r => r.gate === gate).length + 1; c.rounds.push({ gate, round: n, submittedOn: now(), reviewedOn: null, reviewedBy: null, comments: [], decision: 'pending' }); }, 'Sample received at the unit — on the desk for review.'); },
    conceptReviewSample(id, round, comments, decision) {
      touch(db => { const c = db.concepts.find(x => x.id === id); if (!c) return;
        const pending = c.rounds.filter(r => r.decision === 'pending'); const r = pending.find(x => x.round === round) ?? pending[pending.length - 1]; if (!r) return;
        r.comments = comments; r.decision = decision; r.reviewedOn = now(); r.reviewedBy = who(); },
        decision === 'approved' ? 'Approved — comments stay on the record with the round.' : 'Sent back — a new round against the same concept, not a restart.', decision === 'approved' ? 'ok' : 'warn');
    },
    conceptSetSampling(id, choice) {
      touch(db => { const c = db.concepts.find(x => x.id === id); if (!c) return; c.sampling = choice; c.samplingDecided = { on: now(), by: who() }; },
        choice === 'needed' ? 'Sampling first: sourcing sees this once the sample is approved and posted.' : 'No sampling: the request is with sourcing now.');
    },
    conceptSendApproval(id, text) {
      const me = PEOPLE.find(p => p.id === get().personId)!;
      touch(db => { const c = db.concepts.find(x => x.id === id); if (!c) return; c.approvalSentOn = now(); c.approvalBy = me.name;
        const body = `${text} @planning @production @warehouse @store — approved for production. ${c.spec ? `Construction: ${c.spec}. ` : ''}Trainer: this post is the knowledge-repository entry; nothing to retype.`;
        let t = db.threads.find(x => x.kind === 'concept' && x.subjectId === id); if (!t) { t = { id: `t-${Date.now().toString(36)}`, kind: 'concept', subjectId: id, comments: [] }; db.threads.push(t); }
        t.comments.push({ id: `c-${Date.now().toString(36)}`, at: now(), who: me.name, role: me.role, text: body, step: 'Approval', mentions: parseMentions(body) }); },
        'Approval posted once on this record — every role reads the same line; no email, no second copy.');
    },
    conceptConfigureEnigma(id, e) { touch(db => { const c = db.concepts.find(x => x.id === id); if (c) c.enigma = { ...e, configuredOn: now(), by: who() }; }, 'Configured — the option exists in Enigma. Still hidden until it is made live.'); },
    conceptSetName(id, newName, mrp) { touch(db => { const c = db.concepts.find(x => x.id === id); if (!c) return; c.naming = { ...c.naming, newName, mrp, setOn: now() };
        /* the first design takes marketing's name; the others keep theirs */
        const d0 = (c.designs ?? [])[0]; if (d0) { if (d0.finalName && d0.finalName !== newName) d0.nameHistory = [...(d0.nameHistory ?? []), { name: d0.finalName, until: now(), by: who(), note: 'renamed with the fabric' }]; d0.finalName = newName; } }, 'Name and price set — website, sticker and system read the same thing.'); },
    conceptSaveDetails(id, d) {
      const had = !!(get().db.concepts.find(x => x.id === id)?.designs ?? [])[0];
      touch(db => { const c = db.concepts.find(x => x.id === id); if (!c) return; const t = now();
        /* name and price: the website, the sticker and Enigma read this one line */
        c.naming = { ...c.naming, oldName: c.naming.oldName ?? c.name, newName: d.name, mrp: d.mrp, setOn: t };
        /* the one design on the fabric: its product code is minted once and never changes */
        let g = (c.designs ?? [])[0];
        if (!g) { const seq = 4200 + db.concepts.reduce((a, x) => a + (x.designs?.length ?? 0), 0); const code = `BOM-SHI-${d.category === 'Formal' ? 'FM' : 'CS'}-${seq}`; const sizes = d.sizes ?? ['36', '38', '40', '42', '44', '46'];
          g = { id:`dsn-${Date.now().toString(36)}-${seq}`, code, name: d.name, finalName: d.name, style: d.style, category: d.category, mrp: d.mrp, cost: null, productType: 'CUSTOM_DESIGN', weightGrams: null, region: 'IND', stockMode: 'track-quantity', status: 'ACTIVE', salesChannel: null, discountedPrice: null, media: [], sizes,
            variants: sizes.map(sz => ({ size: sz, price: d.mrp, discountedPrice: null, sku: `${code}-${sz}` })), description: d.description, buzzwords: d.buzzwords, enigmaOn: null, liveOn: null, setOn: t, by: who() };
          c.designs = [g]; }
        else { if (g.finalName && g.finalName !== d.name) g.nameHistory = [...(g.nameHistory ?? []), { name: g.finalName, until: t, by: who(), note: 'renamed with the fabric' }];
          Object.assign(g, { finalName: d.name, style: d.style, mrp: d.mrp, description: d.description, buzzwords: d.buzzwords }); }
        /* the product info and the price per size, from the same form */
        Object.assign(g, { cost: d.cost ?? g.cost ?? null, productType: d.productType ?? g.productType, weightGrams: d.weightGrams ?? g.weightGrams ?? null, region: d.region ?? g.region,
          stockMode: d.stockMode ?? g.stockMode, status: d.status ?? g.status, salesChannel: d.salesChannel ?? g.salesChannel ?? null, media: d.media ?? g.media ?? [], sizeOptionName: d.sizeOptionName ?? g.sizeOptionName,
          sizes: d.sizes ?? g.sizes, variants: (d.variants ?? (g.sizes ?? []).map(sz => ({ size: sz, price: d.mrp, discountedPrice: null }))).map(x => ({ size: x.size, price: x.price ?? d.mrp, discountedPrice: x.discountedPrice, sku: `${g!.code}-${x.size}` })) });
        /* sent to Enigma from here: the design row and the consumption rule, in the same save */
        g.enigmaOn = g.enigmaOn ?? t; g.enigmaBy = g.enigmaBy ?? who(); g.enigmaSyncedOn = t;
        c.enigma = { ...c.enigma, template: d.template, consumptionBase: d.base, consumptionBuffer: d.buffer, configuredOn: t, by: who() };
        const f = c.fabricId ? db.fabrics.find(x => x.id === c.fabricId) : null; if (f && d.composition) f.composition = d.composition; },
        had ? 'Saved and synced to Enigma. The sticker shows the new details.' : 'Saved and sent to Enigma: the product code is minted, the consumption rule is set, and the sticker is ready.');
    },
    conceptSetMarketing(id, blurb, channels) { touch(db => { const c = db.concepts.find(x => x.id === id); if (c) c.marketing = { blurb, channels, setOn: now() }; }, 'Marketing story saved — the store and the website will say the same thing.'); },
    conceptGoLive(id) { touch(db => { const c = db.concepts.find(x => x.id === id); if (!c) return; c.liveOn = now(); const f = c.fabricId ? db.fabrics.find(x => x.id === c.fabricId) : null; if (f) f.onHold = false; }, 'Live — orderable in every store and on the website from this moment.'); },
    async attachFiles(kind, subjectId, label, step, files) {
      const metas: Attachment[] = [];
      for (const f of files) { const id = `att-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`; await putFile(id, f); metas.push({ id, kind, subjectId, label, step, name: f.name, size: f.size, mime: f.type || 'application/octet-stream', by: who(), at: now(), stored: true }); }
      touch(db => { db.attachments = db.attachments ?? []; db.attachments.unshift(...metas); }, `${metas.length === 1 ? metas[0].name : `${metas.length} files`} on the record — no Slack needed.`);
    },
    /* the row goes now, the bytes go when the change can no longer be undone —
       deleting the blob first made Undo restore a file that could not be opened */
    removeAttachment(id) { touch(db => { db.attachments = (db.attachments ?? []).filter(a => a.id !== id); }, 'Removed.');
      setTimeout(() => { if (!get().undoStack.some(u => u.db.attachments?.some(a => a.id === id))) void deleteFile(id); }, 8000); },
    resolveMention(commentId, resolved) {
      const me = get().personId;
      touch(db => { (db.threads ?? []).forEach(t => t.comments.forEach(c => { if (c.id !== commentId) return;
        c.resolved = (c.resolved ?? []).filter(r => r.by !== me);
        if (resolved) c.resolved.push({ by: me, at: now() });
      })); }, resolved ? 'Marked resolved — it stays on the record, and whoever asked can see you dealt with it.' : 'Put back on your list.');
    },
    postComment(kind, subjectId, text, step, files) {
      const me = PEOPLE.find(p => p.id === get().personId)!;
      const mentions = parseMentions(text);
      const cid = `c-${Date.now().toString(36)}`;
      if (files?.length) void get().attachFiles('comment', cid, 'Attachment', null, files);
      /* a store writing on a customer order is asking whoever holds the piece: MTM in PP or at a factory → planning; RTW → the hub */
      if (kind === 'order' && subjectId.startsWith('co-') && me.role === 'store') { const co = (get().db.customerOrders ?? []).find(x => x.id === subjectId); const holder: RoleId = co?.kind === 'MTM' ? 'production' : 'warehouse'; if (!mentions.includes(holder)) mentions.push(holder); }
      touch(db => {
        db.threads = db.threads ?? [];
        let t = db.threads.find(x => x.kind === kind && x.subjectId === subjectId);
        if (!t) { t = { id: `t-${Date.now().toString(36)}`, kind, subjectId, comments: [] }; db.threads.push(t); }
        t.comments.push({ id: cid, at: now(), who: me.name, role: me.role, text, step, mentions });
      }, mentions.length ? `Posted. Everyone mentioned sees it on this record until someone replies.` : 'Posted.');
    },

    /* ---------- production unit — RTW gates ---------- */
    submitSample(orderId, vendorId) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; o.samples = o.samples ?? []; if (vendorId) o.sampleVendorId = vendorId;
        o.samples.push({ round: o.samples.length + 1, submittedOn: now(), reviewedOn: null, reviewedBy: null, comments: [], decision: 'pending' });
        const m = o.milestones.find(x => x.key === 'PPS Submission'); if (m && !m.actual) m.actual = now();
        log(o, `Sample round ${o.samples.length} reached the production unit`); }, 'Sample logged — it is on the production unit\'s desk.');
    },
    reviewSample(orderId, round, comments, decision) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); const r = o?.samples.find(x => x.round === round); if (!o || !r) return;
        r.comments = comments; r.decision = decision; r.reviewedOn = now(); r.reviewedBy = who();
        if (decision === 'approved') { const m = o.milestones.find(x => x.key === 'PPS Approval'); if (m && !m.actual) m.actual = now(); }
        log(o, decision === 'approved' ? `PP go-ahead on sample round ${round}${comments.length ? ` · ${comments.length} comment(s) to carry into bulk` : ''}` : `Sample round ${round} sent back — ${comments.filter(c => c.major).length} major comment(s) on the green slip`);
      }, decision === 'approved' ? 'PP go-ahead given. Bulk can be planned.' : 'Sent back with the green slip. The factory owes another round.', decision === 'approved' ? 'ok' : 'warn');
    },
    receiveMaterial(orderId, bomIndex, checked, receivedQty = null, note = '') {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; if (!o.materials?.length) o.materials = defaultMaterials(o);
        const m = o.materials.find(x => x.bomIndex === bomIndex); if (!m) return; m.receivedOn = m.receivedOn ?? now(); m.checked = checked; if (receivedQty != null) m.receivedQty = receivedQty; if (note) m.note = note;
        const line = o.bom[bomIndex]; if (line?.kind === 'fabric') { const ms = o.milestones.find(x => x.key === 'Fabric ETA'); if (ms && !ms.actual && checked === 'ok') ms.actual = now(); }
        /* the sheet's Trims Readiness flips to Yes when every trim and packaging line has landed at the factory */
        const trimLines = o.materials.filter(x => o.bom[x.bomIndex]?.kind !== 'fabric'); if (trimLines.length && trimLines.every(x => x.receivedOn && x.checked === 'ok')) { o.trimsReady = true; const te = o.milestones.find(x => x.key === 'Trims ETA'); if (te && !te.actual) te.actual = now(); }
        log(o, `${line?.item ?? 'material'} received and checked · ${checked}${receivedQty != null ? ` · ${receivedQty} of ${m.requiredQty} ${line?.unit ?? ''}` : ''}${note ? ` · ${note}` : ''}`); }, checked === 'ok' ? 'Received and checked.' : receivedQty != null ? 'Received short. Ask for a cut-short below if the order cannot be made in full.' : 'Received — failed the check.', checked === 'ok' ? 'ok' : 'warn');
    },
    orderTrims(trimId, qty) { touch(db => { const t = (db.trims ?? []).find(x => x.id === trimId); if (!t) return; t.incoming += qty; t.lastOrderedOn = now(); },
      'Bulk order raised. It counts as cover until the delivery lands — head office buys these against the forecast, nothing auto-fires.'); },
    financeSeenGrn(grnId) { touch(db => { const g = (db.grns ?? []).find(x => x.id === grnId); if (g) g.financeSeenOn = now(); }, 'Picked up by finance — GST filing and stock reconciliation can run off it.'); },
    setGrnInvoice(grnId, invoiceNo) { touch(db => { const g = (db.grns ?? []).find(x => x.id === grnId); if (g) g.invoiceNo = invoiceNo.trim() || null; }, invoiceNo.trim() ? 'Invoice matched to the GRN — PO, receipt and invoice now agree on the record.' : 'Invoice cleared.'); },
    receiveTrims(trimId) { touch(db => { const t = (db.trims ?? []).find(x => x.id === trimId); if (!t) return; grn(db, { kind:'trims', ref: t.name, refLabel: `${t.incoming} ${t.unit} ${t.name}`, vendorId: t.vendorId, qty: t.incoming, unit:'pc', rejected: 0, remarks: '' }); t.stock += t.incoming; t.incoming = 0; }, 'Received into the unit. The shelf number just moved.'); },
    issueMaterials(orderId) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return;
        /* fabric is checked in against this order; trims are drawn down off the unit's bulk stock */
        o.materials.forEach(m => { const line = o.bom[m.bomIndex]; const isFabric = line?.kind === 'fabric';
          if (isFabric) { if (m.checked === 'ok' && !m.issuedOn) m.issuedOn = now(); return; }
          if (m.issuedOn) return;
          const t = (db.trims ?? []).find(x => x.name === line?.item);
          if (!t || t.stock < m.requiredQty) return;                 // short — cannot issue what is not on the shelf
          t.stock -= m.requiredQty; m.checked = 'ok'; m.issuedOn = now();
        });
        const fabricDone = o.materials.filter(m => o.bom[m.bomIndex]?.kind === 'fabric').every(m => m.issuedOn); const trimsDone = o.materials.filter(m => o.bom[m.bomIndex]?.kind !== 'fabric').every(m => m.issuedOn);
        o.fabricReady = fabricDone; o.trimsReady = trimsDone;
        const tm = o.milestones.find(x => x.key === 'Trims ETA'); if (tm && !tm.actual && trimsDone) tm.actual = now();
        log(o, 'Checked materials issued to the factory with the approved sample, tech pack and job card'); }, 'Issued. The factory has everything it needs to start.');
    },
    recordQcAudit(orderId, input) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; o.qcAudits = o.qcAudits ?? []; o.qcAudits.push({ ...input, at: now(), by: who() });
        if (input.released) { const m = o.milestones.find(x => x.key === 'FI'); if (m && !m.actual) m.actual = now(); }
        log(o, input.released ? `QC audit · ${input.passed}/${input.checked} passed · released` : `QC audit · ${input.passed}/${input.checked} passed · HELD — ${input.issues}`); },
        input.released ? 'Audit recorded — goods released.' : 'Audit recorded — goods held at the factory until corrected.', input.released ? 'ok' : 'warn');
    },

    /* ---------- production ---------- */
    updateExecution(orderId, patch) { touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; const { costingClosure, ...rest } = patch; Object.assign(o, rest); if (costingClosure) o.costingClosure = { ...o.costingClosure, ...costingClosure }; if (patch.finalFob != null && !o.costingClosure.actual) o.costingClosure.actual = now(); log(o, `Execution updated · ${Object.keys(patch).join(', ')}`); }, 'Saved.'); },

    /** Plan | Revised | Actual, written in one go. An actual that lands late
        pushes every open step behind it by the same number of days. */
    splitDispatch(orderId, lots, reason) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return;
        const sorted = [...lots].sort((a, b) => a.dispatchOn.localeCompare(b.dispatchOn));
        o.split = { at: now(), by: who(), reason, lots: sorted.map(l => ({ ...l, dispatched: false })) };
        const last = sorted[sorted.length - 1];
        const inh = o.milestones[o.milestones.length - 1];
        if (inh && !inh.actual && last && new Date(last.dispatchOn) > new Date(inh.revised ?? inh.plan)) { inh.revised = last.dispatchOn; inh.delayReason = `Split dispatch — ${last.qty} pcs balance by ${new Date(last.dispatchOn).toLocaleDateString('en-IN')}`; }
        log(o, `Split dispatch agreed with factory · ${sorted.map(l => `${l.qty} by ${new Date(l.dispatchOn).toLocaleDateString('en-IN')}`).join(', ')} · ${reason || 'no reason given'}`);
      }, 'Split recorded. The PO stays one row — the balance date now drives its risk.');
    },
    dispatchSplitLot(orderId, index) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); const l = o?.split?.lots[index]; if (!o || !l) return; l.dispatched = true;
        const d = o.milestones.find(m => m.key === 'Dispatch'); if (d && !d.actual) d.actual = now();
        log(o, `Lot ${index + 1} of the split dispatched · ${l.qty} pcs`); }, 'Lot dispatched — the warehouse will receive it as a lot.');
    },
    clearSplit(orderId) { touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; o.split = null; log(o, 'Split cancelled — whole order ships together'); }, 'Split removed.'); },
    sendForSampling(orderId, kind, dueOn) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; o.sampleCycle = o.sampleCycle ?? { rounds: [], approvedOn: null };
        const sc = o.sampleCycle; if (sc.rounds.some(r => !r.outcome)) return;   // one round open at a time
        const n = sc.rounds.filter(r => r.kind === kind).length + 1;
        sc.rounds.push({ n, kind, sentOn: now(), dueOn, sampledOn: null, trialOn: null, outcome: null, remarks: null, cadUpdatedOn: null });
        log(o, `${STAGE_NAME[kind]} round ${n} sent to the factory${dueOn ? ` · due ${new Date(dueOn).toLocaleDateString('en-IN')}` : ''}`); },
        'Sent to the factory; the record chases the due date.');
    },
    skipSampleStage(orderId, kind, skip) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; o.sampleCycle = o.sampleCycle ?? { rounds: [], approvedOn: null };
        const sc = o.sampleCycle; const set = new Set(sc.skipped ?? []); if (skip) set.add(kind); else set.delete(kind); sc.skipped = [...set];
        const left = SAMPLE_STAGES.filter(k => !set.has(k) && !sc.rounds.some(r => r.kind === k && r.outcome === 'approved'));
        if (!left.length && !sc.approvedOn) { sc.approvedOn = now(); sc.approvedBy = who(); }
        log(o, `${STAGE_NAME[kind]} ${skip ? 'not needed for this style' : 'needed after all'}`); },
        skip ? `${STAGE_NAME[kind]} marked not needed.` : `${STAGE_NAME[kind]} is back on the list.`);
    },
    logSampleCycle(orderId, patch) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; o.sampleCycle = o.sampleCycle ?? { rounds: [], approvedOn: null };
        const sc = o.sampleCycle; const r = sc.rounds.find(x => !x.outcome) ?? sc.rounds[sc.rounds.length - 1]; if (!r) return;
        Object.assign(r, patch);
        if (patch.outcome === 'approved') {
          /* the last stage this style needs closes the sample cycle; the bulk order comes next */
          const skipped = new Set(sc.skipped ?? []);
          const left = SAMPLE_STAGES.filter(k => !skipped.has(k) && !sc.rounds.some(x => x.kind === k && x.outcome === 'approved'));
          if (!left.length) { sc.approvedOn = now(); sc.approvedBy = who(); log(o, `${STAGE_NAME[r.kind]} round ${r.n} approved — sampling done, the bulk order can be placed`); }
          else log(o, `${STAGE_NAME[r.kind]} round ${r.n} approved — ${STAGE_NAME[left[0]].toLowerCase()} next`);
        }
        else if (patch.outcome === 'remarks') log(o, `${STAGE_NAME[r.kind]} round ${r.n}: remarks — ${r.remarks ?? 'see the record'} · design updates the CAD and the design, then sends again`);
        else if (patch.cadUpdatedOn) log(o, `CAD and design updated after ${STAGE_NAME[r.kind].toLowerCase()} round ${r.n}`);
        else if (patch.sampledOn) log(o, `${STAGE_NAME[r.kind]} round ${r.n} back from the factory`);
        else if (patch.dueOn) log(o, `${STAGE_NAME[r.kind]} round ${r.n} due ${new Date(patch.dueOn).toLocaleDateString('en-IN')}`); },
        patch.outcome === 'approved' ? 'Approved.' : patch.outcome === 'remarks' ? 'Remarks on the record: update the CAD and the design, then send the next round.' : patch.cadUpdatedOn ? 'CAD and design updated; send the next round.' : 'Logged.');
    },
    setPoCosts(orderId, costs) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; o.poCosts = costs;
        log(o, `PO costs set · logistics ₹${(costs.logistics ?? 0).toLocaleString('en-IN')}${costs.other.length ? ` · ${costs.other.map(x => `${x.label} ₹${x.amount.toLocaleString('en-IN')}`).join(', ')}` : ''}`); }, 'PO costs saved; COGS reads them.');
    },
    ackPo(orderId) { touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o || o.poAckOn) return; o.poAckOn = now(); o.poAckBy = who(); log(o, 'PO acknowledged by the factory'); }, 'PO acknowledged.'); },
    approveAllReceived(orderId) { touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o || o.receivedApprovedOn) return; o.receivedApprovedOn = now(); o.receivedApprovedBy = who(); log(o, 'Factory approved everything received — cloth and trims'); }, 'Approved: the factory has what it needs to make.'); },
    recordQc(orderId, result, note) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; o.qc = [...(o.qc ?? []), { inspectedOn: now(), result, note: note.trim() || null, by: who() }];
        const fi = o.milestones.find(m => m.key === 'FI'); if (fi && result === 'pass' && !fi.actual) fi.actual = now();
        log(o, `QC ${result}${note.trim() ? ` · ${note.trim()}` : ''}`); }, result === 'pass' ? 'QC passed; shipping next.' : result === 'rework' ? 'Rework: back to the factory floor.' : 'Rejected.');
    },
    shipStep(orderId, step, value) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; const sh = o.shipping ?? { awbNo: null, awbOn: null, courier: null, pickedOn: null, shippedOn: null, deliveredOn: null, closedOn: null, shippingCost: null }; o.shipping = sh; const t = now();
        if (step === 'awb') { sh.awbNo = value?.awbNo ?? sh.awbNo; sh.courier = value?.courier ?? sh.courier; sh.awbOn = sh.awbOn ?? t; }
        if (step === 'picked') sh.pickedOn = sh.pickedOn ?? t;
        if (step === 'shipped') { sh.shippedOn = sh.shippedOn ?? t; const d = o.milestones.find(m => m.key === 'Dispatch'); if (d && !d.actual) d.actual = t; }
        if (step === 'delivered') { sh.deliveredOn = sh.deliveredOn ?? t; const d = o.milestones.find(m => m.key === 'Inhouse ETA'); if (d && !d.actual) d.actual = t; }
        if (step === 'closed') { sh.closedOn = sh.closedOn ?? t; o.status = 'Closed'; }
        if (value?.shippingCost != null) sh.shippingCost = value.shippingCost;
        log(o, { awb:`AWB ${sh.awbNo ?? ''} generated${sh.courier ? ` · ${sh.courier}` : ''}`, picked:'Courier picked up', shipped:'Shipped', delivered:'Delivered at BSC · GRN on Enigma', closed:'Done · everything closed' }[step]); },
        { awb:'AWB on the record.', picked:'Picked up.', shipped:'Shipped; the TNA\'s Dispatch is logged.', delivered:'Delivered; the GRN comes back from Enigma by size.', closed:'Closed. COGS can be finalised.' }[step]);
    },
    closeCogs(orderId) { touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o || o.cogsClosedOn) return; o.cogsClosedOn = now(); log(o, 'COGS closed'); }, 'COGS closed for this style.'); },
    /* ---- 14 Nov 2026 ---- */
    updatePack(orderId, patch) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; const p = o.pack ?? JSON.parse(JSON.stringify(EMPTY_PACK)) as RequirementPack;
        if (patch.techPack) p.techPack = { ...p.techPack, ...patch.techPack }; if (patch.techPackFile !== undefined) p.techPackFile = patch.techPackFile; if (patch.fabric) p.fabric = { ...p.fabric, ...patch.fabric }; if (patch.trimCard !== undefined) p.trimCard = patch.trimCard;
        if (patch.trimLines) p.trimLines = patch.trimLines; if (patch.colours) p.colours = patch.colours; if (patch.brief !== undefined) p.brief = patch.brief;
        if (patch.clothBy !== undefined) { p.clothBy = patch.clothBy; o.fabricNominated = patch.clothBy === 'bsc'; o.sourcingMode = patch.clothBy === 'bsc' ? 'bsc-buys' : 'vendor-sources'; }
        if (patch.fabric?.vendorId !== undefined) o.fabricVendorId = patch.fabric.vendorId; if (patch.fabric?.vendorFabricCode !== undefined) o.vendorFabricCode = patch.fabric.vendorFabricCode;
        if (patch.fabric?.blockedMetres !== undefined) o.fabricBlocked = patch.fabric.blockedMetres; if (patch.fabric?.cpm !== undefined) o.costing.cpm = patch.fabric.cpm;
        o.pack = p; });
    },
    sendPack(orderId, early = false) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; const rd = packReadyOf(o); if (!(rd.ready || (early && rd.categoryReady))) return;
        o.pack = { ...(o.pack ?? JSON.parse(JSON.stringify(EMPTY_PACK))), sentOn: now(), sentBy: who() }; o.status = 'Quoting'; o.sourcing = o.sourcing ?? { stage:'vendors', submittedOn: null, extension: null, fabricPo: null };
        o.queryEarly = !rd.ready;
        log(o, rd.ready ? 'Sent to production · requirement complete: tech pack, fabric info, trim card, size break-up, BOM' : 'Sent to counter sourcing before the sizes · factories quote per piece; the PO waits for planning\'s sizes'); },
        early ? 'Sent to counter sourcing. Factories quote per piece; the PO draft waits for Charanjeet\'s sizes.' : 'Sent to Production RTW. Nitin picks factories and sends the cost query.');
    },
    savePlanningSizes(orderId, sizes) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; const b = sizes.filter(x => x.qty > 0); if (!b.length) return;
        o.sizeBreakup = b; o.orderQty = b.reduce((a, x) => a + x.qty, 0); const w = who(); o.sizesBy = { on: now(), by: PEOPLE.find(p => p.name === w)?.role === 'planning' ? w : 'Charanjeet' };
        log(o, `Size-wise quantities added by planning · ${o.orderQty} pcs in ${b.length} sizes`); }, 'Sizes saved. The requirement has its quantities.');
    },
    saveMarketing(orderId, m, done) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return;
        const w = who(); o.marketing = { ...m, buzzwords: m.buzzwords.map(x => x.trim()).filter(Boolean), bullets: m.bullets.filter(Boolean), pointers: m.pointers.filter(Boolean), savedOn: now(), by: PEOPLE.find(p => p.name === w)?.role === 'marketing' ? w : 'Marketing', doneOn: done ? now() : (m.doneOn ?? null) };
        if (o.enigmaProduct) o.enigmaProduct.copy = { title: m.title, description: m.description, bullets: o.marketing.bullets, care: m.fabricCare, seo: m.seo, marketing: o.marketing.pointers, generatedOn: now() };
        log(o, done ? 'Marketing details done · ready for go-live' : 'Marketing details saved'); }, done ? 'Marketing details done. The style is ready to go live once it lands.' : 'Saved.');
    },
    confirmStockCheck(orderId, input) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); const sc = o?.stockCheck; if (!o || !sc || sc.checkedOn) return;
        const w = who(); const by = PEOPLE.find(p => p.name === w)?.role === 'materials' ? w : 'Desai'; const at = now();
        sc.lines = sc.lines.map(l => { const i = input.find(x => x.idx === l.idx); if (!i) return l; const q = Math.max(0, Math.min(l.bomQty, i.sendQty)); const short = q < l.bomQty;
          return { ...l, sendQty: q, vendor: i.vendor, rest: short ? (i.rest ?? 'bsc') : null, restVendor: short ? i.restVendor : null, restRate: short ? i.restRate : null, remark: i.remark }; });
        const changed = applyDesai(db, o, sc.lines, 'the stock check', at, by);
        sc.checkedOn = at; sc.by = by;
        log(o, `BOM confirmed by Desai on the PO draft${changed.length ? ` · updated (${changed.length} change${changed.length === 1 ? '' : 's'})` : ' · BSC has all of it'} · on to ${o.poApproval?.needs.length ? 'the approvers' : 'the PO'}`); },
        'Confirmed. The PO draft moves on to the approvers.');
      /* approval was skipped: the PO is raised now; a group waits until every style on it is confirmed */
      const o = get().db.orders.find(x => x.id === orderId); const a = o?.poApproval;
      if (o && a && !o.poNo && approvalOf(o).approved) {
        const grp = a.group ? get().db.orders.filter(x => x.poApproval?.group === a.group && !x.poNo) : [o];
        if (grp.every(x => approvalOf(x).approved)) { let shared: string | null = null; grp.forEach((x, k) => { finishPoApproval(x.id, x.poApproval!, false, a.group ? shared : null); if (k === 0 && a.group) shared = get().db.orders.find(y => y.id === x.id)?.poNo ?? null; }); }
      }
    },
    sendMaterial(orderId, transferId, idx, qty, dispatch, shipmentNo = null) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); const t = o?.transfers?.find(x => x.id === transferId); const l = t?.lines.find(x => x.idx === idx); if (!o || !t || !l || l.sentOn || l.dropped) return;
        const at = now(); const w = who(); const by = PEOPLE.find(p => p.name === w)?.role === 'materials' ? w : 'Desai';
        l.sendQty = Math.max(0, Math.min(l.bomQty, qty)); l.sentOn = at; l.sentBy = by; l.shipmentNo = shipmentNo;
        const amount = Math.round(l.sendQty * l.rate); const no = nextSupplyInvoiceNo(db); l.invoiceNo = no;
        const to = materialMailTo(db, o);
        o.poInvoices = [...(o.poInvoices ?? []), { id: `inv-${Date.now().toString(36)}-${idx}`, doc: 'invoice', direction: 'bsc-to-factory', kind: o.bom[idx]?.kind === 'fabric' ? 'fabric' : 'trim', no, amount, what: `${l.item}: ${l.sendQty} ${l.unit} sent by BSC on ${t.no}${shipmentNo ? ` · shipment ${shipmentNo}` : ''}${dispatch ? ` · ${dispatch}` : ''}`, file: `${no.replace(/\//g, '-')}.pdf`, on: at, by, note: 'mailed when Desai sent it', lines: [{ item: l.item, qty: l.sendQty, unit: l.unit, rate: l.rate, amount }], mailedTo: to, mailedOn: at }];
        if (o.bom[idx]?.kind === 'fabric' && o.fabricNominated) { o.fabricSupply = o.fabricSupply ?? { boughtOn: null, sentToFactoryOn: null, metresSent: null, receipt: null }; if (!o.fabricSupply.sentToFactoryOn) { o.fabricSupply.sentToFactoryOn = at; o.fabricSupply.metresSent = l.sendQty; } }
        if (t.lines.every(x => x.sentOn || x.dropped)) { t.sentOn = at; t.by = by; t.dispatch = dispatch; }
        log(o, `${l.item} sent by Desai · ${l.sendQty} ${l.unit}${shipmentNo ? ` · shipment ${shipmentNo}` : ''} · invoice ${no} ₹${amount} mailed to the factory, merchandiser, production and finance`); },
        'Sent. The invoice is mailed to the factory, the merchandiser, production and finance, and logged on the PO.');
    },
    sendMaterials(orderId, items, shipmentNo, dispatch, mail) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o || !items.length) return;
        const at = now(); const w = who(); const by = PEOPLE.find(p => p.name === w)?.role === 'materials' ? w : 'Desai';
        const no = nextSupplyInvoiceNo(db); const inv: { item: string; qty: number; unit: string; rate: number; amount: number }[] = [];
        items.forEach(it => { const t = o.transfers?.find(x => x.id === it.transferId); const l = t?.lines.find(x => x.idx === it.idx && !x.sentOn && !x.dropped); if (!t || !l) return;
          l.sendQty = Math.max(0, Math.min(l.bomQty, it.qty)); l.sentOn = at; l.sentBy = by; l.shipmentNo = shipmentNo; l.dispatch = dispatch; l.invoiceNo = no; l.mail = mail;
          /* the balance stays on Desai's list as its own line for the next shipment */
          const left = Math.round((l.bomQty - l.sendQty) * 100) / 100; if (left > 0) t.lines.splice(t.lines.indexOf(l) + 1, 0, { ...l, bomQty: left, sendQty: left, sentOn: null, sentBy: null, shipmentNo: null, dispatch: null, invoiceNo: null, mail: null, was: null, balanceOf: l.bomQty });
          inv.push({ item: l.item, qty: l.sendQty, unit: l.unit, rate: l.rate, amount: Math.round(l.sendQty * l.rate) });
          if (o.bom[it.idx]?.kind === 'fabric' && o.fabricNominated) { o.fabricSupply = o.fabricSupply ?? { boughtOn: null, sentToFactoryOn: null, metresSent: null, receipt: null }; if (!o.fabricSupply.sentToFactoryOn) { o.fabricSupply.sentToFactoryOn = at; o.fabricSupply.metresSent = l.sendQty; } }
          if (t.lines.every(x => x.sentOn || x.dropped)) { t.sentOn = at; t.by = by; t.dispatch = dispatch; } });
        if (!inv.length) return; const amount = inv.reduce((a, x) => a + x.amount, 0);
        const fabric = items.some(it => o.bom[it.idx]?.kind === 'fabric');
        o.poInvoices = [...(o.poInvoices ?? []), { id: `inv-${Date.now().toString(36)}`, doc: 'invoice', direction: 'bsc-to-factory', kind: fabric ? 'fabric' : 'trim', no, amount, what: `${inv.map(x => `${x.item} ${x.qty} ${x.unit}`).join(', ')} sent by BSC · shipment ${shipmentNo}${dispatch ? ` · ${dispatch}` : ''}`, file: `${no.replace(/\//g, '-')}.pdf`, on: at, by, note: 'mailed when Desai sent it', lines: inv, mailedTo: [...mail.to, ...mail.cc], mailedOn: at }];
        log(o, `Sent by ${by} · ${inv.length} item${inv.length > 1 ? 's' : ''} · shipment ${shipmentNo} · invoice ${no} ₹${amount} mailed to ${mail.to.join(', ')}`); },
        'Sent. One invoice and one mail went for these items; anything left stays on the list.');
    },
    setBomHsn(orderId, idx, hsn) { touch(db => { const o = db.orders.find(x => x.id === orderId); const l = o?.bom[idx]; if (!o || !l) return; l.hsn = hsn; }); },
    newTransfer(orderId) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; makeTransfer(db, o); }, 'Transfer note written. It is with Desai.');
    },
    sendTransfer(orderId, transferId, input, dispatch) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); const t = o?.transfers?.find(x => x.id === transferId); if (!o || !t || t.sentOn) return;
        const w = who(); const by = PEOPLE.find(p => p.name === w)?.role === 'materials' ? w : 'Desai'; const at = now();
        t.lines = t.lines.map(l => { const i = input.find(x => x.idx === l.idx); if (!i) return l; const send = Math.max(0, Math.min(l.bomQty, i.sendQty));
          const short = send < l.bomQty;
          return { ...l, sendQty: send, vendor: i.vendor, rest: short ? (i.rest ?? 'bsc') : null, restVendor: short ? i.restVendor : null, restRate: short ? i.restRate : null, remark: i.remark }; });
        const changed = applyDesai(db, o, t.lines, t.no, at, by);
        /* the invoice for what went */
        const sent = t.lines.filter(l => l.sendQty > 0); const lines = sent.map(l => ({ item: l.item, qty: l.sendQty, unit: l.unit, rate: l.rate, amount: Math.round(l.sendQty * l.rate) }));
        const amount = lines.reduce((a, l) => a + l.amount, 0);
        if (lines.length && amount) { const no = `BSC/INV/${String(4100 + db.orders.reduce((a, x) => a + (x.poInvoices ?? []).filter(i => i.lines).length, 0) + 1)}`; t.invoiceNo = no;
          o.poInvoices = [...(o.poInvoices ?? []), { id: `inv-${Date.now().toString(36)}`, doc: 'invoice', direction: 'bsc-to-factory', kind: sent.some(l => o.bom[l.idx]?.kind === 'fabric') ? 'fabric' : 'trim', no, amount, what: `Material sent by BSC on ${t.no}: ${lines.map(l => l.item).join(', ')}`, file: `${no.replace(/\//g, '-')}.pdf`, on: at, by: 'PLM', note: `made from transfer note ${t.no} on Desai's send`, lines }]; }
        t.sentOn = at; t.by = by; t.dispatch = dispatch; const m = transferMailOf(db, o, t); t.mail = { to: m.to, cc: m.cc, attachments: m.attachments };
        const fab = sent.find(l => o.bom[l.idx]?.kind === 'fabric');
        if (fab && o.fabricNominated) { o.fabricSupply = o.fabricSupply ?? { boughtOn: null, sentToFactoryOn: null, metresSent: null, receipt: null }; if (!o.fabricSupply.sentToFactoryOn) { o.fabricSupply.sentToFactoryOn = at; o.fabricSupply.metresSent = fab.sendQty; } }
        log(o, `${t.no} sent by Desai · ${sent.length} line${sent.length === 1 ? '' : 's'}${t.invoiceNo ? ` · invoice ${t.invoiceNo} ₹${amount}` : ''} · mailed to the factory${changed.length ? ` · BOM updated by Desai (${changed.length} change${changed.length === 1 ? '' : 's'})` : ''}`); },
        'Sent. The invoice for what went is made and mailed to the factory with the transfer note.');
    },
    sendCostQuery(orderId, factoryIds, deadline, mail = null, files = null) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o || !factoryIds.length) return; const m = mail ?? costQueryMail(db, o, factoryIds, deadline, files);
        o.costQuery = { sentOn: now(), by: who(), deadline, to: m.to, cc: m.cc, factoryIds, replies: [], mail, files };
        log(o, `Cost query mailed to ${factoryIds.map(id => db.vendors.find(v => v.id === id)?.name ?? id).join(', ')} · reply by ${fmtDate(deadline)} · cc merchandiser`); },
        'Cost query mailed to the factories with the requirement and the cost form; the merchandiser is copied.');
    },
    replyCostQuery(orderId, vendorId, reply) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o?.costQuery) return; o.costQuery.replies = o.costQuery.replies.filter(r => r.vendorId !== vendorId);
        o.costQuery.replies.push({ vendorId, repliedOn: now(), ...reply });
        log(o, `${db.vendors.find(v => v.id === vendorId)?.name ?? vendorId} replied · ₹${reply.cost}/pc · ${reply.leadDays} days${reply.fabricBy ? ` · prefers: ${FABRIC_BY_LABEL[reply.fabricBy]}` : ''}`); },
        'Reply logged. Category drafts the PO on the one it picks.');
    },
    raisePoOnReply(orderId, vendorId, fabricBy, doc = null, poNo = null) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); const rp = o?.costQuery?.replies.find(r => r.vendorId === vendorId); if (!o || !rp || o.poNo) return;
        if (!o.enigmaProduct || !approvalOf(o).approved || o.poApproval?.vendorId !== vendorId) return;   // 17 Nov 2026: SKUs in Enigma and the approval come first
        o.vendorId = vendorId; o.poDate = now(); o.poNo = poNo ?? `PO #${15500 + new Set(db.orders.filter(x => x.poNo).map(x => x.poNo)).size + 1}`; o.poGroup = o.poApproval?.group ?? null; if (!o.bomFrozen) o.bomFrozen = { on: now(), by: who(), from: 'the PO' }; o.status = 'Open'; o.finalFob = rp.cost; o.costingClosure.actual = now();
        if (doc) { const t = poTotalsOf(doc); o.poDoc = doc; o.finalFob = Math.round(t.avgRate * 100) / 100 || rp.cost;
          const logi = doc.charges.find(c => /logistic|freight|transport/i.test(c.label)); o.poCosts = { logistics: logi?.amount ?? null, other: doc.charges.filter(c => c !== logi) }; }
        o.fabricNominated = fabricBy === 'bsc'; o.sourcingMode = fabricBy === 'bsc' ? 'bsc-buys' : 'vendor-sources';
        o.merchant = o.merchant ?? MERCHANDISERS[db.orders.filter(x => x.status === 'Open').length % 3];
        o.milestones = buildMilestones(o.category as GarmentCategory, o.poDate);
        if (!o.materials?.length) o.materials = defaultMaterials(o); if (!o.sampleVendorId) o.sampleVendorId = vendorId;
        const needsHemming = !!o.semiStitched;
        o.poMail = { on: now(), to: [], cc: [], deliveryLocation: o.deliverTo ?? deliveryLocationOf(needsHemming), needsHemming, fabricBy, clothVendorSent: fabricBy !== 'factory' };
        makeTransfer(db, o);   // 26 Nov 2026: no invoice with the PO mail; what BSC sends goes on Desai's list, and each material's invoice is mailed when he sends it
        const m = poMailOf(db, o); o.poMail.to = m.to; o.poMail.cc = m.cc; o.poMail.sentOn = null;
        /* BSC supplies the cloth: the factory raises no fabric PO, so that block is not needed on this TNA; it still logs the cloth received (Fabric ETA) */
        if (fabricBy === 'bsc') o.milestones.forEach(m => { if (m.key === 'Fabric PO' || m.key === 'Yarn PO') { m.skipped = { on: now(), by: who() }; m.actual = m.plan; } });
        o.tnaPlan = { sentOn: now(), submittedOn: null, by: null }; o.poAckOn = null;
        o.factoryPo = { raisedOn: now(), by: who(), docsSent: ['Tech pack', 'Trim card', 'Size break-up', 'BOM', 'TNA form'], docsMissing: [] };
        o.fabricSupply = o.fabricSupply ?? { boughtOn: null, sentToFactoryOn: null, metresSent: null, receipt: null };
        log(o, `PO raised to ${db.vendors.find(v => v.id === vendorId)?.name} · ₹${rp.cost}/pc · deliver to ${o.poMail.deliveryLocation} · PO mail composed with the TNA form · ${FABRIC_BY_LABEL[fabricBy]}`); },
        'PO raised.');
    },
    sendPoMail(orderId, mail = null) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o?.poMail || o.poMail.sentOn) return; const m = mail ?? poMailOf(db, o); o.poMail.sentOn = now(); o.poMail.mail = mail; o.poMail.to = m.to; o.poMail.cc = m.cc;
        log(o, `${o.poNo} mailed to the factory and the merchandiser · deliver to ${o.poMail.deliveryLocation} · TNA form attached`); }, 'PO mailed to the factory and the merchandiser, with the delivery location and the TNA form.');
    },
    submitTnaPlan(orderId, plans) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return;
        if (plans) o.milestones.forEach(m => { const v = plans[m.key]; if (v) m.plan = v; });
        /* the TNA comes back from the factory through the merchandiser: record the merchandiser, not whoever clicked in the walkthrough */
        const me = PEOPLE.find(p => p.id === get().personId); const merch = o.merchant ?? 'Nitin Singh'; const by = me?.role === 'merchandiser' ? me.name : merch;
        o.tnaPlan = { sentOn: o.tnaPlan?.sentOn ?? o.poDate ?? now(), submittedOn: now(), by }; o.poAckOn = o.poAckOn ?? now(); o.poAckBy = o.poAckBy ?? by;
        log(o, `TNA form back from the factory · planned dates for ${o.milestones.filter(m => !m.skipped).length} steps`); },
        'Planned dates on the TNA. The merchandiser follows them up from here.');
    },
    recordQcCheck(orderId, point, result, remarks, aesthetic = null, file = null) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; const pt = QC_POINTS.find(p => p.key === point); if (!pt) return;
        o.qcChecks = o.qcChecks ?? []; o.qcChecks.push({ point, on: now(), by: who(), result, remarks, aesthetic: aesthetic || null, file: file || null });
        if (result === 'pass') { const m = o.milestones.find(x => x.key === pt.closes); if (m && !m.actual) m.actual = now(); }
        log(o, `QC · ${pt.label} ${result === 'pass' ? 'passed' : result === 'note' ? 'remarks' : 'failed'}${remarks ? ` · ${remarks}` : ''}${file ? ` · file ${file}` : ''}`); },
        result === 'pass' ? 'Passed. The TNA block is logged; the merchandiser sees it.' : result === 'note' ? 'Remarks saved. The factory and the merchandiser see them.' : 'Failed with remarks. The factory corrects and resubmits; the merchandiser sees the remarks.');
    },
    reviseTarget(orderId, field, to, why) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; const from = o[field];
        o.targetRevisions = [...(o.targetRevisions ?? []), { on: now(), by: who(), field, from, to, why }];
        if (field === 'targetInhouse') o.targetInhouse = String(to); else o.targetCost = Number(to);
        log(o, `${field === 'targetInhouse' ? 'Target in-house' : 'Target cost'} revised · ${field === 'targetInhouse' ? `${fmtDate(String(from))} → ${fmtDate(String(to))}` : `₹${from} → ₹${to}`} · ${why}`); },
        'Target revised; the earlier value stays on the record.');
    },
    askPoApproval(orderId, vendorId, fabricBy, needs, deadline, note, doc) {
      let made: PoApproval | null = null; let rev = false;
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o || !o.enigmaProduct) return;   // no PO draft before the SKUs are in Enigma
        const revision = !!o.poNo;   // 17 Nov 2026: a raised PO is changed directly and sent for approval again; no separate edit access
        o.poApproval = { vendorId, fabricBy, needs, deadline, askedOn: now(), by: who(), note, decisions: [], doc, kind: revision ? 'revision' : 'new' }; made = o.poApproval; rev = revision;
        const t = poTotalsOf(doc); o.stockCheck = null; makeStockCheck(o, t.pcs);
        log(o, `${revision ? `Revised ${o.poNo}` : 'PO draft'} sent for approval · ${db.vendors.find(v => v.id === vendorId)?.name ?? vendorId} · ${t.pcs} pcs · ₹${Math.round(t.total)} · ${needs.length ? `needs ${needs.map(r => r === 'hod' ? 'HOD' : 'finance').join(' and ')} · by ${fmtDate(deadline)}` : `approval skipped${note ? ` · ${note}` : ''}`}`); },
        get().db.orders.find(x => x.id === orderId)?.stockCheck ? 'Sent. It goes to Desai first to confirm the BOM, then to the approvers.' : needs.length ? 'Sent for approval. It is raised and mailed by itself once approved.' : 'Approval skipped.');
      if (made && !needs.length && !get().db.orders.find(x => x.id === orderId)?.stockCheck) finishPoApproval(orderId, made as PoApproval, rev);
    },
    decidePoApproval(orderId, role, approved, comment, rework = null) {
      /* a PO that carries several requirements is approved or rejected once, for all of them */
      const done: { id: string; a: PoApproval; revision: boolean }[] = [];
      touch(db => { const o0 = db.orders.find(x => x.id === orderId); if (!o0?.poApproval || !o0.poApproval.needs.includes(role) || approvalOf(o0).withDesai) return;
        const g = o0.poApproval.group ?? null; const all = g && !o0.poNo ? db.orders.filter(x => x.poApproval?.group === g && !x.poNo) : [o0];
        all.forEach(o => { if (!o.poApproval || !o.poApproval.needs.includes(role)) return;
          o.poApproval.decisions.push({ role, by: who(), on: now(), approved, comment, rework: approved ? null : rework });
          log(o, `${role === 'hod' ? 'HOD' : 'Finance'} ${approved ? 'approved' : 'did not approve'} the ${o.poNo ? 'revised PO' : all.length > 1 ? `PO · ${all.length} styles on it` : 'PO'}${comment ? ` · ${comment}` : ''}`);
          if (approvalOf(o).approved) done.push({ id: o.id, a: o.poApproval, revision: !!o.poNo }); }); },
        approved ? 'Approved.' : 'Not approved. It goes back to category with your remarks to change and send again.', approved ? 'ok' : 'warn');
      let shared: string | null = null;
      done.forEach((d, k) => { finishPoApproval(d.id, d.a, d.revision, d.a.group ? shared : null); if (k === 0 && d.a.group) shared = get().db.orders.find(x => x.id === d.id)?.poNo ?? null; });
    },
    askCombinedPo(orderIds, vendorId, needs, deadline, note) {
      const fin: { id: string; a: PoApproval }[] = [];
      touch(db => { const os = orderIds.map(id => db.orders.find(x => x.id === id)).filter((o): o is ProductionOrder => !!o && !o.poNo && !!o.enigmaProduct && !!o.costQuery?.replies.some(r => r.vendorId === vendorId));
        if (!os.length) return; const group = os.length > 1 ? `pog-${Date.now().toString(36)}` : null; const fac = db.vendors.find(v => v.id === vendorId)?.name ?? vendorId;
        os.forEach(o => { const rp = o.costQuery!.replies.find(r => r.vendorId === vendorId)!; const fabricBy = (o.pack?.clothBy ?? 'bsc-vendor') as FabricBy; const doc = poDraftOf(o, rp.cost, rp.lines);
          o.poApproval = { vendorId, fabricBy, needs, deadline, askedOn: now(), by: who(), note, decisions: [], doc, kind: 'new', group }; const t = poTotalsOf(doc);
          o.stockCheck = null; makeStockCheck(o, t.pcs);
          if (!o.bomFrozen) o.bomFrozen = { on: now(), by: who(), from: 'the PO draft' };
          log(o, `PO draft sent for approval · ${fac} · ${t.pcs} pcs · ₹${Math.round(t.total)}${group ? ` · one PO with ${os.length - 1} other style${os.length === 2 ? '' : 's'}` : ''} · ${needs.length ? `needs ${needs.map(r => r === 'hod' ? 'HOD' : 'finance').join(' and ')} · by ${fmtDate(deadline)}` : 'approval skipped'}`);
          if (!needs.length && !o.stockCheck) fin.push({ id: o.id, a: o.poApproval }); }); },
        `One PO drafted for ${orderIds.length} style${orderIds.length === 1 ? '' : 's'}. It goes to Desai first to confirm the BOM, then to the approvers.`);
      let shared: string | null = null;
      fin.forEach((d, k) => { finishPoApproval(d.id, d.a, false, shared); if (k === 0) shared = get().db.orders.find(x => x.id === d.id)?.poNo ?? null; });
    },
    setConsignment(orderId, file) { touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; o.consignment = { file, on: now(), by: who() }; log(o, `3PL consignment report uploaded · ${file}`); }, 'Consignment report read. The count is filled from it.'); },
    bomFromReply(orderId, vendorId) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); const r = o?.costQuery?.replies.find(x => x.vendorId === vendorId); if (!o || !r || r.consumptionPerPc == null) return;
        o.bom = o.bom.map(l => l.kind === 'fabric' ? { ...l, qtyPerPc: r.consumptionPerPc!, wastagePct: r.wastagePct ?? l.wastagePct ?? null, qtyBasis: 'factory' as const, widthIn: l.widthIn ?? o.pack?.fabric.widthIn ?? null } : l);
        o.costing.consumption = Math.round(r.consumptionPerPc * (1 + (r.wastagePct ?? 0) / 100) * 100) / 100;
        log(o, `BOM cloth quantity taken from ${db.vendors.find(v => v.id === vendorId)?.name ?? vendorId}'s quote · ${r.consumptionPerPc} m per piece${r.wastagePct != null ? ` · ${r.wastagePct}% wastage` : ''}`); }, 'The cloth line now carries the factory\'s consumption and wastage.');
    },
    bomStandards(orderId) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; const std = CONSUMPTION_DEFAULT[o.category as GarmentCategory];
        o.bom = o.bom.map(l => l.qtyPerPc != null ? l : l.kind === 'fabric' ? { ...l, qtyPerPc: std?.qty ?? 1.6, wastagePct: l.wastagePct ?? 3, qtyBasis: 'standard' as const, widthIn: l.widthIn ?? o.pack?.fabric.widthIn ?? 57 }
          : { ...l, qtyPerPc: /button/i.test(l.item) ? 12 : 1, qtyBasis: 'standard' as const });
        log(o, `BOM quantities filled from the ${o.category} standard · an estimate until the factory quotes`); }, 'Standard quantities filled. They are an estimate until the factory quotes.');
    },
    freezeBom(orderId) { touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; o.bomFrozen = { on: now(), by: who(), from: null }; log(o, 'BOM quantities frozen for the costing · they are the reference for what is sent to the factory'); }, 'BOM quantities frozen.'); },
    reviseBom(orderId, why) { touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; o.bomFrozen = null; o.bomRevisions = [...(o.bomRevisions ?? []), { on: now(), by: who(), why }]; log(o, `BOM quantities reopened for revision · ${why}`); }, 'BOM reopened. Change the quantities and freeze them again.'); },
    requestPoEdit(orderId, needs, reason) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o?.poNo || !needs.length) return;
        o.poEdit = { needs, reason, askedOn: now(), by: who(), grants: [] };
        log(o, `Edit access asked on ${o.poNo} · ${reason} · from ${needs.map(r => r === 'hod' ? 'HOD' : 'finance').join(' and ')}`); }, 'Edit access asked.');
    },
    grantPoEdit(orderId, role, granted, comment) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o?.poEdit || !o.poEdit.needs.includes(role)) return;
        o.poEdit.grants.push({ role, by: who(), on: now(), granted, comment });
        log(o, `${role === 'hod' ? 'HOD' : 'Finance'} ${granted ? 'gave' : 'declined'} edit access on ${o.poNo}${comment ? ` · ${comment}` : ''}`); },
        granted ? 'Edit access given.' : 'Edit access declined.', granted ? 'ok' : 'warn');
    },
    addPoPayment(orderId, p) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return;
        o.poPayments = [...(o.poPayments ?? []), { ...p, id: `pay-${Date.now().toString(36)}`, by: who(), via: 'manual' }];
        log(o, `Payment logged on ${o.poNo ?? 'the style'} · ₹${p.amount}${p.ref ? ` · ${p.ref}` : ''}`); }, 'Payment logged. The remaining payable is updated.');
    },
    addPoPayments(rows) {
      let n = 0;
      touch(db => { rows.forEach((r, i) => { const key = r.poNo.replace(/[^0-9a-z]/gi, '').toLowerCase(); const o = db.orders.find(x => x.poNo && x.poNo.replace(/[^0-9a-z]/gi, '').toLowerCase().endsWith(key.replace(/^po/, '')));
        if (!o || !(r.amount > 0)) return; n++;
        o.poPayments = [...(o.poPayments ?? []), { id: `pay-${Date.now().toString(36)}-${i}`, on: r.on, amount: r.amount, ref: r.ref, note: r.note, by: who(), via: 'upload' }];
        log(o, `Payment from finance's upload · ₹${r.amount}${r.ref ? ` · ${r.ref}` : ''}`); }); },
        'Payments uploaded. Each PO\'s remaining payable is updated.');
      return n;
    },
    removePoPayment(orderId, id) { touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; o.poPayments = (o.poPayments ?? []).filter(x => x.id !== id); log(o, 'A payment entry was removed'); }); },
    addBomOptions(orderId, items) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o || !items.length) return;
        items.forEach(({ idx, opt }, k) => { const l = o.bom[idx]; if (!l) return; l.options = [...(l.options ?? []), { ...opt, id: `bo-${Date.now().toString(36)}-${idx}-${k}`, by: who(), on: now() }]; });
        /* several options switched off: the one vendor sourcing names is the line's supplier straight away */
        if (!BOM_MULTI_OPTIONS) items.forEach(({ idx }) => { const l = o.bom[idx]; const op = l?.options?.slice(-1)[0]; if (!l || !op) return; l.options = [op]; l.chosen = op.id; l.suppliedBy = op.suppliedBy; l.vendor = op.vendor; if (op.rate != null) l.rate = op.rate; l.gstPct = op.gstPct ?? null; l.vendorState = op.state ?? null; });
        log(o, `Sourcing added ${items.length} vendor${BOM_MULTI_OPTIONS ? ` option${items.length === 1 ? '' : 's'}` : items.length === 1 ? '' : 's'} on the BOM`); }, BOM_MULTI_OPTIONS ? 'Options added. Category picks one per line.' : 'Vendor added.');
    },
    removeBomOption(orderId, idx, optId) {
      touch(db => { const l = db.orders.find(x => x.id === orderId)?.bom[idx]; if (!l) return; l.options = (l.options ?? []).filter(x => x.id !== optId);
        if (l.chosen === optId) { l.chosen = null; delete l.suppliedBy; l.vendor = null; } });
    },
    pickBomOptions(orderId, picks) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return;
        picks.forEach(({ idx, optId }) => { const l = o.bom[idx]; const op = l?.options?.find(x => x.id === optId); if (!l || !op) return;
          l.chosen = op.id; l.suppliedBy = op.suppliedBy; l.vendor = op.vendor; if (op.rate != null) l.rate = op.rate; l.gstPct = op.gstPct ?? null; l.vendorState = op.state ?? null;
          /* the cloth line carries the cloth choice the rest of the record reads: who supplies it, the vendor, its code and rate */
          if (l.kind === 'fabric') { const p = o.pack ?? JSON.parse(JSON.stringify(EMPTY_PACK)) as RequirementPack; const by = op.suppliedBy === 'bsc' ? 'bsc' : op.suppliedBy === 'nominated' ? 'bsc-vendor' : 'factory';
            const v = op.vendor ? db.vendors.find(x => x.name.toLowerCase() === op.vendor!.toLowerCase()) : null;
            p.clothBy = by; o.fabricNominated = by === 'bsc'; o.sourcingMode = by === 'bsc' ? 'bsc-buys' : 'vendor-sources';
            p.fabric = { ...p.fabric, vendorId: by === 'factory' ? null : (v?.id ?? p.fabric.vendorId), vendorFabricCode: op.code ?? p.fabric.vendorFabricCode, rate: op.rate ?? p.fabric.rate ?? null, readiness: p.fabric.readiness ?? 'available' };
            o.fabricVendorId = p.fabric.vendorId; o.vendorFabricCode = p.fabric.vendorFabricCode; o.pack = p; } });
        log(o, `Category picked the vendor option on ${picks.length} BOM line${picks.length === 1 ? '' : 's'}`); }, 'Picked.');
    },
    generateSupplyInvoice(orderId) {
      { const o = get().db.orders.find(x => x.id === orderId); const n = o ? bomOpenOf(o).open.length : 0;
        if (n) { touch(() => {}, `${n} BOM line${n === 1 ? '' : 's'} still without a vendor. Finish the BOM first.`, 'warn'); return; } }
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; makeSupplyInvoice(db, o); },
        'Invoice generated and logged. It goes with the PO mail and comes off what BSC owes on the PO.');
    },
    bulkCreateRequirements(rows) {
      touch(db => { rows.forEach((r, i) => { const id = `ord-${Date.now().toString(36)}-${i}`; const nominated = r.clothBy === 'bsc';
        db.orders.unshift({
          category: r.category, subCategory: r.subCategory, styleName: r.styleName, program: null, launchMonth: null, fit: r.category.includes('hirt') ? 'Tailored Fit' : null,
          orderQty: r.sizeBreakup.reduce((a, x) => a + x.qty, 0), sizeBreakup: r.sizeBreakup, targetInhouse: r.targetInhouse, targetCost: r.targetCost, styleHandover: iso(TODAY), fabricNominated: nominated, remarks: '', semiStitched: r.semiStitched,
          fabricBrief: { look: r.fabric ?? r.styleName, composition: r.content, colour: r.colours[0] ?? null, weightGsm: null, referenceFabricId: null, notes: '' }, source: 'design',
          id, poNo: null, fabricQuotes: [], fabricVendorId: null, fabricMetres: null, vendorId: null, poDate: null, finalFob: null,
          costingClosure: { revised: null, plan: iso(addDays(TODAY, 10)), actual: null },
          bom: defaultBom(r.category, r.styleName, nominated), costing: defaultCosting(r.category),
          sampleVendorId: null, samples: [], materials: [], qcAudits: [], merchant: null, jobCardNo: null, fabricReady: false, trimsReady: false, milestones: [],
          shipheroName: r.styleName, vendorFabricCode: null, enigmaCode: null, fabricBlocked: null, sourcing: { stage: 'vendors', submittedOn: null, extension: null, fabricPo: null },
          cutQty: null, deliveredQty: null, rejectedQty: null, receipts: [], split: null, status: 'Requirement',
          pack: { ...structuredClone(EMPTY_PACK), colours: r.colours, clothBy: r.clothBy, fabric: { ...structuredClone(EMPTY_PACK).fabric, description: r.fabric, content: r.content } },
          activity: [{ at: now(), who: who(), what: 'Requirement created · bulk upload' }],
        } as ProductionOrder); }); },
        `${rows.length} requirement${rows.length === 1 ? '' : 's'} created from the sheet. Open each to add its files.`);
      return rows.length;
    },
    addPoInvoice(orderId, inv) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; o.poInvoices = [...(o.poInvoices ?? []), { ...inv, id: `inv-${Date.now().toString(36)}`, on: now(), by: who() }];
        log(o, `${inv.doc === 'debit-note' ? 'Debit note' : inv.doc === 'credit-note' ? 'Credit note' : 'Invoice'} logged on the PO · ${inv.direction === 'bsc-to-factory' ? 'BSC → factory' : 'factory → BSC'} · ${inv.no} · ₹${inv.amount} · ${inv.what}`); }, 'Invoice logged against the PO for reconciliation.');
    },
    matchPoInvoice(orderId, id, on) { touch(db => { const o = db.orders.find(x => x.id === orderId); const r = o?.poInvoices?.find(x => x.id === id); if (!o || !r) return; r.matched = on ? { on: now(), by: who() } : null; log(o, `${r.no} ${on ? 'matched with the physical invoice' : 'match undone'}`); }, on ? 'Matched with the physical invoice. It can be paid.' : 'Match undone.'); },
    payPoInvoice(orderId, id, ref, receipt) { touch(db => { const o = db.orders.find(x => x.id === orderId); const r = o?.poInvoices?.find(x => x.id === id); if (!o || !r || r.paid) return; const at = now();
        r.paid = { on: at, by: who(), ref, receipt }; o.poPayments = [...(o.poPayments ?? []), { id: `pay-${Date.now().toString(36)}`, on: at, amount: r.amount, ref, note: `against ${r.no}`, by: who() } as never];
        log(o, `${r.no} paid · ₹${r.amount}${ref ? ` · ${ref}` : ''}${receipt ? ` · receipt ${receipt}` : ''}`); }, 'Marked paid and added to the payments on the PO.'); },
    confirmReturn(orderId, retId, receivedQty, note) { touch(db => { const o = db.orders.find(x => x.id === orderId); const r = o?.materialReturns?.find(x => x.id === retId); if (!o || !r || r.receivedOn) return; const at = now();
        r.receivedQty = receivedQty; r.receivedOn = at; r.by = who(); r.note = note;
        o.poInvoices = [...(o.poInvoices ?? []), { id: `inv-${Date.now().toString(36)}`, doc: 'debit-note', direction: 'factory-to-bsc', kind: 'other', no: note.no, amount: note.amount, what: `${r.item}: ${receivedQty} ${r.unit} back from the factory · PO revision ${r.rev}`, file: note.file, on: at, by: who(), note: 'material returned' }];
        log(o, `${r.item}: ${receivedQty} of ${r.qty} ${r.unit} back from the factory · debit note ${note.no}`); }, 'Return confirmed and the debit note logged on the PO.'); },
    removePoInvoice(orderId, id) { touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; o.poInvoices = (o.poInvoices ?? []).filter(x => x.id !== id); }); },
    pickFactory(orderId, vendorId, why) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o || o.poNo || (o.poApproval && approvalOf(o).state !== 'rejected')) return;
        o.factoryPick = { vendorId, by: who(), on: now(), why }; log(o, `${db.vendors.find(v => v.id === vendorId)?.name ?? vendorId} selected for the PO${why ? ` · ${why}` : ''}`); },
        'Selected. Category drafts the PO on this factory.');
    },
    logFactoryBuy(orderId, idx, patch) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); const l = o?.bom[idx]; if (!o || !l) return;
        const was = o.factoryBuys?.[String(idx)] ?? { poNo: null, orderedOn: null, expectedOn: null, receivedOn: null, receivedQty: null, note: null, by: null, on: null };
        const fb = { ...was, ...patch, by: who(), on: now() }; o.factoryBuys = { ...(o.factoryBuys ?? {}), [String(idx)]: fb };
        const need = Math.ceil(bomQtyOf({ ...l, qtyPerPc: l.qtyPerPc ?? 0 }, o.orderQty)!);
        if (l.kind === 'fabric' && !o.fabricNominated) {   // the cloth keeps feeding the TNA's Fabric PO and Fabric ETA, as before
          o.factoryCloth = { vendor: l.vendor ?? o.factoryCloth?.vendor ?? null, poNo: fb.poNo, poOn: fb.orderedOn, metres: o.factoryCloth?.metres ?? need, receivedOn: fb.receivedOn, metresReceived: fb.receivedQty, note: fb.note };
          const po = o.milestones.find(m => m.key === 'Fabric PO'); if (po && fb.orderedOn && !po.actual) po.actual = fb.orderedOn;
          const eta = o.milestones.find(m => m.key === 'Fabric ETA'); if (eta && fb.receivedOn && !eta.actual) eta.actual = fb.receivedOn;
          if (fb.receivedOn) o.fabricReady = true; }
        if (fb.receivedOn) { if (!o.materials?.length) o.materials = defaultMaterials(o); const m = o.materials.find(x => x.bomIndex === idx);
          if (m) { m.receivedOn = fb.receivedOn; m.receivedQty = fb.receivedQty; m.checked = (fb.receivedQty ?? need) >= need ? 'ok' : 'fail'; }
          const trimLines = o.materials.filter(x => o.bom[x.bomIndex]?.kind !== 'fabric'); if (trimLines.length && trimLines.every(x => x.receivedOn && x.checked === 'ok')) { o.trimsReady = true; const te = o.milestones.find(x => x.key === 'Trims ETA'); if (te && !te.actual) te.actual = now(); } }
        log(o, fb.receivedOn ? `${l.item} received at the factory · ${fb.receivedQty ?? need} of ${need} ${l.unit}` : `Factory ordered ${l.item}${fb.poNo ? ` · ${fb.poNo}` : ''}${fb.expectedOn ? ` · due ${fmtDate(fb.expectedOn)}` : ''}`); },
        'Logged for the factory.');
    },
    logFactoryCloth(orderId, patch) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; o.factoryCloth = { vendor: null, poNo: null, poOn: null, metres: null, receivedOn: null, metresReceived: null, note: null, ...(o.factoryCloth ?? {}), ...patch };
        const po = o.milestones.find(m => m.key === 'Fabric PO'); if (po && o.factoryCloth.poOn && !po.actual) po.actual = o.factoryCloth.poOn;
        const eta = o.milestones.find(m => m.key === 'Fabric ETA'); if (eta && o.factoryCloth.receivedOn && !eta.actual) eta.actual = o.factoryCloth.receivedOn;
        if (o.factoryCloth.receivedOn) o.fabricReady = true;
        log(o, o.factoryCloth.receivedOn ? `Factory received its cloth · ${o.factoryCloth.metresReceived ?? '—'} m${o.factoryCloth.vendor ? ` from ${o.factoryCloth.vendor}` : ''}` : `Factory raised its fabric PO${o.factoryCloth.poNo ? ` ${o.factoryCloth.poNo}` : ''}${o.factoryCloth.vendor ? ` on ${o.factoryCloth.vendor}` : ''} · ${o.factoryCloth.metres ?? '—'} m`); },
        'Logged. It shows on the TNA too.');
    },
    receivePoFabric(orderId, fabricId, metres, on = null) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); const f = o?.poFabrics?.find(x => x.id === fabricId); if (!o || !f) return; f.metresReceived = metres; f.receivedOn = on ?? now();
        log(o, `${f.colour} cloth received · ${metres} m of ${f.metresNeeded} m`); }, 'Counted in. The factory checks it next.');
    },
    qcPoFabric(orderId, fabricId, result, note) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); const f = o?.poFabrics?.find(x => x.id === fabricId); if (!o || !f) return; f.qc = result; f.qcOn = now(); f.qcNote = note || null; if (result === 'passed') f.decision = null;
        log(o, `${f.colour} cloth ${result === 'passed' ? 'passed' : 'FAILED'} the factory's check${note ? ` · ${note}` : ''}${result === 'failed' ? ' · the other colours carry on' : ''}`); },
        result === 'passed' ? 'Passed. The colour goes into production.' : 'Failed. Nitin holds the colour for a replacement or drops it; the other colours carry on.');
    },
    decidePoFabric(orderId, fabricId, kind, replacementBy = null) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); const f = o?.poFabrics?.find(x => x.id === fabricId); if (!o || !f) return;
        f.decision = kind === 'hold' ? { kind, replacementBy, by: who(), on: now() } : { kind, newRequirementId: null, by: who(), on: now() };
        if (kind === 'drop') { const live = (o.poFabrics ?? []).filter(x => x.decision?.kind !== 'drop'); const pcs = live.reduce((a, x) => a + x.qty, 0);
          o.cutRatios = o.cutRatios ?? []; o.cutRatios.push({ askedOn: now(), by: who(), askedByRole: 'production', kind: 'ratio', trigger: 'other', reason: `${f.colour} dropped from this run (cloth failed the factory's check, no replacement) · ${pcs} pcs stay on the PO`, originalBreakup: o.sizeBreakup.map(x => ({ ...x })), given: null, sentToFactoryOn: null }); }
        log(o, kind === 'hold' ? `${f.colour} on hold · replacement cloth${replacementBy ? ` by ${fmtDate(replacementBy)}` : ''} · continues under this PO` : `${f.colour} dropped from this run · an alternative comes as a separate PO · category to give the cut ratio for the rest`); },
        kind === 'hold' ? 'On hold. The colour continues under this PO once the replacement is in.' : 'Dropped. Category gives a new cut ratio for the colours that stay; raise a separate requirement for the alternative.');
    },
    resumePoFabric(orderId, fabricId, metres) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); const f = o?.poFabrics?.find(x => x.id === fabricId); if (!o || !f) return; f.resumedOn = now(); f.metresReceived = metres; f.qc = 'passed'; f.qcOn = now();
        log(o, `${f.colour} replacement cloth received · ${metres} m · passed · the colour continues`); }, 'Replacement in. The colour is back in the run.');
    },
    raiseAlternativeFor(orderId, fabricId) {
      const o = get().db.orders.find(x => x.id === orderId); const f = o?.poFabrics?.find(x => x.id === fabricId); if (!o || !f) return null;
      const id = get().createRequirement({ category: o.category, subCategory: o.subCategory, styleName: `${o.styleName.replace(/\s*·.*$/, '')} · alternative for ${f.colour}`, program: o.program, launchMonth: o.launchMonth, fit: o.fit, orderQty: f.qty,
        sizeBreakup: o.sizeBreakup.map(x => ({ size: x.size, qty: Math.round(x.qty * f.qty / Math.max(1, o.orderQty)) })), targetInhouse: o.targetInhouse, targetCost: o.targetCost, styleHandover: now(), fabricNominated: o.fabricNominated, remarks: `Alternative for ${f.colour} dropped from ${o.poNo}`,
        fabricBrief: o.fabricBrief ? { ...o.fabricBrief, colour: null, notes: `alternative to ${f.colour} on ${o.poNo}; cloth failed the factory's check` } : null, source: 'design' } as Parameters<AppState['createRequirement']>[0]);
      touch(db => { const o2 = db.orders.find(x => x.id === orderId); const f2 = o2?.poFabrics?.find(x => x.id === fabricId); if (f2?.decision?.kind === 'drop') f2.decision.newRequirementId = id; if (o2) log(o2, `Separate requirement raised for ${f.colour}'s alternative`); });
      return id;
    },
    addToEnigma(orderId, p) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; const was = o.enigmaProduct;
        o.enigmaProduct = { ...p, addedOn: was?.addedOn ?? now(), by: was?.by ?? who(), editedOn: was ? now() : null, copy: was?.copy ?? null };
        log(o, was ? `Enigma entry edited · ${p.code} · ${p.name} · ₹${p.mrp} · ${p.skus.length} sizes` : `Added to Enigma · ${p.code} · ${p.name} · ₹${p.mrp} · ${p.skus.length} sizes`); }, 'Saved to Enigma with every size.');
    },
    setEnigmaCopy(orderId, copy) { touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o?.enigmaProduct) return; o.enigmaProduct.copy = copy; log(o, 'Product and marketing details saved'); }, 'Product and marketing details saved.'); },
    uploadInvoice(orderId, inv) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return;
        if (o.invoice?.mailedOn) o.dispatches = [...(o.dispatches ?? []), o.invoice];   // the earlier dispatch stays; this one is the next part shipment
        const part = (o.dispatches ?? []).length + 1;
        o.invoice = { ...inv, poNo: o.poNo, part, uploadedOn: now(), by: who(), mailedOn: null, mailedTo: [] };
        /* 7 Dec 2026: the factory's invoice also lands on the PO's invoices for finance to match and pay */
        o.poInvoices = [...(o.poInvoices ?? []), { id: `inv-${Date.now().toString(36)}-f`, doc: 'invoice', direction: 'factory-to-bsc', kind: 'other', no: inv.no, amount: inv.amount, what: `Factory invoice · ${inv.packedPcs ?? inv.packingList.reduce((a, x) => a + x.qty, 0)} pcs${part > 1 ? ` · part shipment ${part}` : ''}`, file: inv.file ?? null, on: now(), by: who(), note: 'uploaded by the merchandiser' }];
        const d = o.milestones.find(x => x.key === 'Dispatch'); if (d && !d.actual) d.actual = now();
        log(o, `${part > 1 ? `Part shipment ${part} · ` : ''}Invoice ${inv.no}, packing list (${inv.packedPcs ?? inv.packingList.reduce((a, x) => a + x.qty, 0)} pcs)${inv.eway ? ` and e-way bill ${inv.eway.no}` : ''} added against ${o.poNo}`); },
        'Added against the PO. Send them to Prince when ready.');
    },
    mailInvoice(orderId, mail = null) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o?.invoice || o.invoice.mailedOn) return; const m = mail ?? invoiceMailOf(db, o); o.invoice.mailedOn = now(); o.invoice.mailedTo = m.to; o.invoice.mail = mail;
        log(o, `Invoice ${o.invoice.no}, packing list and e-way bill mailed to Prince`); }, 'Mailed to Prince at the warehouse, copying Nitin and the merchandiser.');
    },
    skipMilestone(orderId, key, skip) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); const m = o?.milestones.find(x => x.key === key); if (!o || !m) return;
        if (skip) { m.skipped = { on: now(), by: who() }; m.actual = m.actual ?? m.revised ?? m.plan; m.revised = null; m.delayReason = null; log(o, `"${key}" not needed for this PO`); }
        else { m.skipped = null; m.actual = null; log(o, `"${key}" needed after all`); } },
        skip ? `${key} marked not needed; the chain flows past it.` : `${key} is back on the plan.`);
    },
    setMilestone(orderId, key, patch, move) {
      touch(db => {
        const o = db.orders.find(x => x.id === orderId); if (!o) return;
        let idx = o.milestones.findIndex(m => m.key === key);
        if (idx < 0) {
          /* a step the category's plan leaves out, added to this PO by logging a date for it; kept in the sheet's order */
          if (!(MILESTONES as readonly string[]).includes(key)) return;
          o.milestones.push({ key, label: key, owner: (MILESTONE_OWNER[key] ?? 'production') as RoleId, stage: PRE_PRODUCTION.has(key) ? 'pre-production' : 'production', plan: patch.plan ?? patch.actual ?? now(), revised: null, actual: null, delayReason: null });
          o.milestones.sort((a, b) => (MILESTONES as readonly string[]).indexOf(a.key) - (MILESTONES as readonly string[]).indexOf(b.key));
          idx = o.milestones.findIndex(m => m.key === key); log(o, `"${key}" added to this PO's plan`);
        }
        const m = o.milestones[idx];
        Object.assign(m, patch); if (patch.actual) m.skipped = null;
        /* 25 Nov 2026: the merchandiser chose which later steps move (all, some or none) and by how much; only open steps move */
        if (move) {
          const moved: string[] = [];
          if (move.days !== 0) o.milestones.slice(idx + 1).forEach(d => { if (d.actual || d.skipped || !move.keys.includes(d.key)) return;
            d.revised = iso(addDays(d.revised ?? d.plan, move.days)); d.delayReason = `Moved with "${m.key}" (${move.days > 0 ? '+' : ''}${move.days}d)`; moved.push(d.key); });
          if (m.actual) m.revised = null;
          const what = m.actual ? `"${m.key}" done ${fmtDate(m.actual)}` : patch.revised ? `"${m.key}" revised to ${fmtDate(patch.revised)} · ${m.delayReason ?? 'no reason'}` : `"${m.key}" saved`;
          log(o, `${what} · ${moved.length ? `${moved.length} later step${moved.length === 1 ? '' : 's'} moved ${move.days > 0 ? '+' : ''}${move.days}d: ${moved.join(', ')}` : 'later steps left as they were'}`);
          return;
        }
        if (m.actual) {
          const slip = Math.max(0, daysBetween(m.plan, m.actual));
          m.revised = null;
          if (slip > 0) o.milestones.slice(idx + 1).forEach(d => {
            if (d.actual) return;
            const cur = d.revised ? Math.max(0, daysBetween(d.plan, d.revised)) : 0;
            if (slip > cur) { d.revised = iso(addDays(d.plan, slip)); d.delayReason = d.delayReason ?? `Pushed by "${m.key}" landing ${slip}d late`; }
          });
          log(o, slip > 0 ? `"${m.key}" done ${slip}d late — ${o.milestones.length - idx - 1} downstream steps moved` : `"${m.key}" done on time`);
        } else if (patch.revised) log(o, `"${m.key}" revised to ${new Date(patch.revised).toLocaleDateString('en-IN')} · ${m.delayReason ?? 'no reason'}`);
      });
      get().toast('Saved.');
    },
    setTrackerConfig(cfg, replan) {
      let n = 0;
      touch(db => { db.trackerConfig = { ...cfg, updatedOn: now(), updatedBy: who() }; applyTrackerConfig(db.trackerConfig);
        if (replan) db.orders.filter(o => o.status === 'Open' && o.poDate).forEach(o => { const fresh = buildMilestones(o.category as GarmentCategory, o.poDate!); let changed = false;
          o.milestones.forEach(m => { if (m.actual) return; const f = fresh.find(x => x.key === m.key); if (f && f.plan !== m.plan) { m.plan = f.plan; changed = true; } });
          if (changed) { n++; log(o, 'Planned dates re-plotted from the lead-time config'); } }); });
      get().toast(replan ? `Config saved · ${n} open PO${n === 1 ? '' : 's'} re-planned (actual dates untouched).` : 'Config saved — applies to the next PO raised.', 'ok', true);
    },
    notifyMerchant(orderId, milestoneKey, kind) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return; log(o, `Alert sent to ${o.merchant ?? 'the merchandiser'} · ${milestoneKey} ${kind === 'overdue' ? 'overdue' : 'due'}`); }, 'Alert sent to the merchandiser — it is on the order\'s log.');
    },
    updateEscalation(id, patch) {
      touch(db => { const e = db.escalations.find(x => x.id === id); if (!e) return; Object.assign(e, patch); if (patch.status === 'Resolved' || patch.status === 'Accepted delay') e.closedAt = now(); }, 'Escalation updated.');
    },

    /* ---------- warehouse ---------- */
    receiveLot(orderId, input) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return;
        o.receipts = o.receipts ?? [];
        if (input.cutQty != null) o.cutQty = input.cutQty; if (o.cutQty == null) o.cutQty = o.orderQty;
        o.receipts.push({ at: now(), qty: input.qty, rejected: input.rejected, by: who(), note: input.note, balanceExpectedOn: input.balanceExpectedOn, ...(input.bySize ? { bySize: input.bySize } : {}) });
        grn(db, { kind:'rtw-po', ref: o.poNo ?? o.id, refLabel: o.styleName, vendorId: o.vendorId, qty: input.qty, unit:'pc', rejected: input.rejected, remarks: input.note });
        o.deliveredQty = o.receipts.reduce((a, l) => a + l.qty, 0); o.rejectedQty = o.receipts.reduce((a, l) => a + l.rejected, 0);
        const disp = o.milestones.find(m => m.key === 'Dispatch'); if (disp && !disp.actual) disp.actual = now();
        const balance = Math.max(0, o.cutQty - o.deliveredQty - o.rejectedQty);
        if (balance === 0 || input.closeShort) { const last = o.milestones[o.milestones.length - 1]; if (last && !last.actual) last.actual = now(); o.status = 'Closed'; log(o, `Lot ${o.receipts.length}: ${input.qty} received · ${input.rejected} rejected · PO closed${balance ? ` short by ${balance}` : ''}`); }
        else log(o, `Lot ${o.receipts.length}: ${input.qty} received · ${input.rejected} rejected · balance ${balance}${input.balanceExpectedOn ? ` expected ${new Date(input.balanceExpectedOn).toLocaleDateString('en-IN')}` : ''} — PO stays open`);
      }, input.closeShort ? 'Lot recorded — PO closed short.' : 'Lot recorded.');
    },
    receive(orderId, input) {
      touch(db => { const o = db.orders.find(x => x.id === orderId); if (!o) return;
        Object.assign(o, input);
        const last = o.milestones[o.milestones.length - 1]; if (last && !last.actual) last.actual = now();
        o.status = 'Closed'; log(o, `Received ${input.deliveredQty}/${input.cutQty} · ${input.rejectedQty} rejected · PO closed`);
      }, 'Receipt recorded. PO closed.');
    },
    storeInward(kind, id, receivedQty, note) {
      const storeId = get().storeId; const item = storeInboundOf(get().db, storeId).find(x => x.kind === kind && x.id === id); if (!item) return;
      const got = receivedQty != null ? Math.max(0, Math.min(item.qty, receivedQty)) : item.qty;
      const short = item.qty - got;
      touch(db => {
        const st = db.stores.find(x => x.id === storeId);
        if (kind === 'sto') { const t = db.transfers.find(x => x.id === id); if (t) { if (!t.arrivedOn) t.arrivedOn = now(); t.closedOn = now(); if (short > 0) t.shortfall = { sentQty: item.qty, receivedQty: got, note: note ?? '', on: now(), by: st?.name ?? 'store', resolvedOn: null, resolution: null }; } }
        if (kind === 'mtm' || kind === 'rtw') { const o = (db.customerOrders ?? []).find(x => x.id === id); if (o) { o.stage = 'delivered'; o.scans.push({ stage:'delivered', at: now(), by: `${st?.name ?? 'store'} · received` }); } }
        if (kind === 'launch') { const l = (db.launches ?? []).find(x => x.id === id); l?.pieces.forEach(p => { if (p.storeId === storeId && p.dispatchedOn && !p.receivedOn) p.receivedOn = now(); }); }
        if (kind === 'book') { const b = (db.swatchBooks ?? []).find(x => x.id === id); if (b) b.receivedOn = now(); }
        if (kind === 'swatch') { const sw = db.swatchDispatches.find(x => x.id === id); if (sw) sw.confirmedOn = now(); }
        if (kind === 'request') { const r = (db.stockRequests ?? []).find(x => x.id === id); if (r) r.status = 'received'; }
        if (kind === 'fit') { const f = (db.fitSamples ?? []).find(x => x.id === id); if (f) { f.receivedOn = now(); f.state = 'ok'; } }
        if (kind === 'return') { const r = db.returns.find(x => x.id === id); if (r?.factoryLeg) { r.factoryLeg.backAtStoreOn = now(); r.stage = 'back-at-store'; } }
        grn(db, { kind:'store-inward', ref: item.what.split(' · ')[0], refLabel: `${item.what} → ${st?.name ?? storeId}`, vendorId: null, storeId, qty: got, unit:'pc', rejected: 0, remarks: short > 0 ? `SHORT · ${got} of ${item.qty} received${note ? ` · ${note}` : ''}` : item.detail });
      }, short > 0 ? `Counted in ${got} of ${item.qty} — the warehouse is told about the ${short} missing.` : kind === 'sto' ? 'Counted in — the STO is closed and your stock now matches the box.' : kind === 'mtm' || kind === 'rtw' ? 'Received at the store — ready for the customer.' : 'Counted in.');
    },
    dispatchFitSample(storeId, fit, size) { touch(db => { db.fitSamples = db.fitSamples ?? []; db.fitSamples.unshift({ id:`fit-${Date.now().toString(36)}`, storeId, fit, size, dispatchedOn: now(), receivedOn: null, state:'ok' }); }, `${fit} ${size} fit sample on its way — the store counts it in on arrival.`); },
    markFitSample(id, state) { touch(db => { const f = (db.fitSamples ?? []).find(x => x.id === id); if (f) f.state = state; }, state === 'ok' ? 'Marked fine.' : state === 'worn' ? 'Marked worn — the unit sees a replacement is due.' : 'Marked missing — the unit sees a replacement is due.', state === 'ok' ? 'ok' : 'warn'); },
    resolveShortfall(transferId, resolution, note) {
      touch(db => { const t = db.transfers.find(x => x.id === transferId); if (t?.shortfall && !t.shortfall.resolvedOn) { t.shortfall.resolvedOn = now(); t.shortfall.resolution = resolution; t.shortfall.resolutionNote = note; } },
        resolution === 'balance-sent' ? 'Balance sent — the store will see it under Received from the unit.' : 'Written off — the gap is closed with a reason on the STO.');
    },
    closeTransfer(id) { touch(db => { const t = db.transfers.find(x => x.id === id); if (t) t.closedOn = now(); }, 'STO closed on receipt.'); },

    /* ---------- store ---------- */
    confirmSwatch(id) { touch(db => { const s = db.swatchDispatches.find(x => x.id === id); if (s) { s.confirmedOn = now(); s.confirmedBy = who(); } }, 'Received. Design sees it on the fabric\u2019s Sent to stores step.'); },
    raiseReturn(input) {
      const id = `ret-${Date.now().toString(36)}`;
      touch(db => { const o = input.orderId ? (db.customerOrders ?? []).find(x => x.id === input.orderId) : null;
        db.returns.unshift({ styleName: input.styleName, reason: input.reason, wants: input.wants, remarks: input.remarks, id, caseNo: `RET-${4100 + db.returns.length + 1}`, storeId: get().storeId, kind: input.kind ?? (o?.kind === 'MTM' ? 'MTM' : 'RTW'), orderId: input.orderId ?? null, openedOn: now(), stage: 'raised', slaDays: 10, attempts: [], factoryLeg: null, refund: null, closedOn: null }); }, 'Return raised. First rung is alteration or refit — the ladder is on the record.');
      if (input.wants === 'Credit note') get().startResolution(id, 'store-credit', 'piece taken back · credit note generated');
      return id;
    },
    startResolution(id, step, note, where, extra) {
      const toFactory = step === 'remake' || (step === 'alteration' && where === 'factory');
      const toUnit = step === 'alteration' && where === 'hemming-unit';
      touch(db => { const r = db.returns.find(x => x.id === id); if (!r || r.closedOn) return;
        const o = r.orderId ? (db.customerOrders ?? []).find(x => x.id === r.orderId) : null; const f = o?.fabricId ? db.fabrics.find(x => x.id === o.fabricId) : null; const opt = o?.optionId ? db.options.find(x => x.id === o.optionId) : null; const amount = f?.mrp ?? opt?.mrp ?? 2990;
        r.attempts.push({ step, startedOn: now(), by: who(), outcome: 'pending', note, decidedOn: null, where: step === 'alteration' ? (where ?? 'store') : step === 'remake' ? 'factory' : undefined });
        if (step === 'store-credit') { const a = r.attempts[r.attempts.length - 1]; a.outcome = 'accepted'; a.decidedOn = now(); r.refund = { kind:'store-credit', amount, requestedOn: now(), movedOn: now(), by: who() }; r.stage = 'refunded'; r.closedOn = now();
          const cust = o?.customer ?? null; if (cust) { db.creditLedger = db.creditLedger ?? []; db.creditLedger.unshift({ id:`cr-${Date.now().toString(36)}`, creditNoteNo: `CN-${r.caseNo.replace('RET-', '')}`, customer: cust, at: now(), amount, note: `credit note CN-${r.caseNo.replace('RET-', '')} · ${r.styleName} returned`, by: who(), storeId: r.storeId, caseId: r.id, orderId: o?.id ?? null }); } }
        else if (step === 'exchange') { const a = r.attempts[r.attempts.length - 1]; a.outcome = 'accepted'; a.decidedOn = now(); a.note = `${extra?.size ? `swapped for size ${extra.size}` : 'swapped'}${note ? ` · ${note}` : ''}`; r.stage = 'closed'; r.closedOn = now();
          /* the new size leaves the shelf; the returned piece goes back on it only when nothing is wrong with the piece itself */
          if (opt && extra?.size) { opt.stockBySize[extra.size] = Math.max(0, (opt.stockBySize[extra.size] ?? 0) - 1); if (o?.size && ['Fit', 'Changed mind', 'Wrong size sent'].includes(r.reason)) opt.stockBySize[o.size] = (opt.stockBySize[o.size] ?? 0) + 1; } }   // the store gives it on the spot
        else if (step === 'refund') { r.refund = { kind:'refund', amount, requestedOn: now(), movedOn: null, by: null }; r.stage = 'back-at-store'; }
        else if (toFactory && r.kind === 'MTM') { r.factoryLeg = { factoryId: r.factoryLeg?.factoryId ?? null, sentOn: null, receivedAtFactoryOn: null, backAtStoreOn: null }; }
        else if (toUnit) { r.hemLeg = { destination: 'store', handedOn: null, inwardAtWarehouseOn: null, atUnitOn: null, hemmedOn: null, backAtWarehouseOn: null, dispatchedOn: null, deliveredOn: null }; }
      }, step === 'exchange' ? 'Swapped from the shelf — case closed, stock moved.' : step === 'store-credit' ? 'Piece taken back — credit note generated on the customer\'s account, good for a year. Case closed.' : step === 'refund' ? 'Refund requested — finance sees it on Today; the store sees the moment it moves.' : step === 'alteration' && where !== 'factory' ? 'Alteration by the store\'s own tailor — nothing travels; the customer tries it here.' : `${step[0].toUpperCase()}${step.slice(1)} started — the piece goes to the factory.`);
    },
    decideResolution(id, outcome, note) {
      touch(db => { const r = db.returns.find(x => x.id === id); const a = r?.attempts[r.attempts.length - 1]; if (!r || !a || a.outcome !== 'pending') return;
        a.outcome = outcome; a.decidedOn = now(); if (note) a.note = a.note ? `${a.note} · ${note}` : note;
        if (outcome === 'accepted') { r.closedOn = now(); r.stage = 'closed'; } },
        outcome === 'accepted' ? 'Customer happy — case closed on the record.' : 'Not enough — the next rung of the ladder is open.', outcome === 'accepted' ? 'ok' : 'warn');
    },
    sendReturnToFactory(id, factoryId) { touch(db => { const r = db.returns.find(x => x.id === id); if (!r) return; r.factoryLeg = { factoryId, sentOn: now(), receivedAtFactoryOn: null, backAtStoreOn: null }; r.stage = 'at-factory'; }, 'Piece handed to the vehicle — the factory scans it in; no need to ask on Slack whether it reached.'); },
    redeemCredit(customer, amount, orderId, note) {
      touch(db => { db.creditLedger = db.creditLedger ?? []; const bal = db.creditLedger.filter(e => e.customer === customer).reduce((a, e) => a + e.amount, 0); const amt = Math.min(amount, bal); if (amt <= 0) return;
        db.creditLedger.unshift({ id:`cr-${Date.now().toString(36)}`, customer, at: now(), amount: -amt, note: note || 'spent on a bill', by: who(), storeId: get().storeId, caseId: null, orderId }); },
      `₹${amount.toLocaleString('en-IN')} of store credit applied.`);
    },
    sendReturnToHemming(id, destination) { touch(db => { const r = db.returns.find(x => x.id === id); if (!r) return;
      r.hemLeg = { destination, handedOn: now(), inwardAtWarehouseOn: null, atUnitOn: null, hemmedOn: null, backAtWarehouseOn: null, dispatchedOn: null, deliveredOn: null }; r.stage = 'at-factory'; },
      'Handed to the vehicle for the warehouse. The warehouse inwards it, sends it to the hemming unit, and every hop from here is a scan.'); },
    hemLegStep(id, step) {
      const msg: Record<HemLegStep, string> = { inwardAtWarehouse: 'Inwarded at the warehouse — next stop the hemming unit.', atUnit: 'Scanned in at the hemming unit.', hemmed: 'Hemmed — on its way back to the warehouse.', backAtWarehouse: 'Back at the warehouse — to dispatch.', dispatched: 'Dispatched.', delivered: 'Delivered — the store confirms with the customer.' };
      touch(db => { const r = db.returns.find(x => x.id === id); const h = r?.hemLeg; if (!r || !h) return;
        const key = (`${step}On`) as keyof NonNullable<ReturnCase['hemLeg']>; (h as unknown as Record<string, string | null>)[key] = now();
        if (step === 'dispatched') r.stage = 'back-at-store';
      }, msg[step]);
    },
    factoryReceivedReturn(id) { touch(db => { const r = db.returns.find(x => x.id === id); if (r?.factoryLeg) r.factoryLeg.receivedAtFactoryOn = now(); }, 'Scanned in at the factory. The store can see it arrived.'); },
    returnDoneAtFactory(id) { touch(db => { const r = db.returns.find(x => x.id === id); if (r?.factoryLeg) { r.stage = 'back-at-store'; } }, 'Work done — the piece is on its way back to the store to count in.'); },
    approveRefund(id) { touch(db => { const r = db.returns.find(x => x.id === id); if (!r?.refund || r.refund.kind !== 'refund') return; r.refund.approvedOn = now(); r.refund.approvedBy = who(); }, 'Refund approved — finance can move the money.'); },
    moveRefund(id) { touch(db => { const r = db.returns.find(x => x.id === id); if (!r?.refund) return; r.refund.movedOn = now(); r.refund.by = who(); r.stage = 'refunded'; const a = r.attempts[r.attempts.length - 1]; if (a && a.outcome === 'pending') { a.outcome = 'accepted'; a.decidedOn = now(); } r.closedOn = now(); }, 'Moved — the store sees it, and can tell the customer.'); },
    writeOffStock(input) {
      touch(db => { const opt = db.options.find(x => x.id === input.optionId); if (!opt) return; const q = Math.min(input.qty, opt.stockBySize[input.size] ?? 0); opt.stockBySize[input.size] = Math.max(0, (opt.stockBySize[input.size] ?? 0) - q);
        db.writeOffs = db.writeOffs ?? []; db.writeOffs.unshift({ id:`wo-${Date.now().toString(36)}`, storeId: get().storeId, optionId: opt.id, styleName: opt.styleName, size: input.size, qty: q, reason: input.reason, disposition: input.disposition, at: now(), by: who(), backAtUnitOn: null }); },
        'Written off — the system stock dropped the moment you decided, so it cannot be sold twice or counted as cover.', 'warn');
    },
    updateReturn(id, patch) { touch(db => { const r = db.returns.find(x => x.id === id); if (r) Object.assign(r, patch); }, 'Saved.'); },
    /* One number for a reservation, used by every path that touches it: punch,
       edit, scan out, cancel. It used to be reserved per piece × qty and
       released per piece, so a 3-piece order leaked two shirts' cloth forever. */
    punchBill(inputs) {
      const billNo = `BILL-${Date.now().toString(36).toUpperCase().slice(-5)}`;
      return inputs.map((i, k) => get().punchOrder({ ...i, billNo, _idSuffix: String(k) }));
    },
    punchOrder(input) {
      const { _idSuffix, ...rest } = input; input = rest;
      const id = `co-${Date.now().toString(36)}${_idSuffix ?? ''}`;
      touch(db => {
        db.customerOrders = db.customerOrders ?? [];
        const f = input.fabricId ? db.fabrics.find(x => x.id === input.fabricId) : null;
        db.customerOrders.unshift({ ...input, billNo: input.billNo ?? null, id, orderNo: `BSC-${73100 + db.customerOrders.length + 1}`, storeId: get().storeId, punchedOn: now(), stage: 'punched', tag: input.tag ?? (input.express ? 'urgent' : 'normal'), planId: null, factoryId: null, changeSeenOn: null, changeToldFactoryOn: null, changeFactorySeenOn: null, consumptionM: input.kind === 'MTM' ? consumptionFor(f?.family === 'Linen' ? 1.85 : 1.6) : null, scans: [], revisions: [],
          spec: input.kind === 'MTM' ? (input.spec ?? defaultSpec()) : null, measurements: input.kind === 'MTM' ? (input.measurements ?? defaultMeasurements()) : null, pattern: input.kind === 'MTM' ? (input.pattern ?? defaultPattern()) : null,
          bespoke: f?.bucket === 'BESPOKE' ? { code: mintBespokeCode(f.vendorId, db.customerOrders.length + 1), requestedOn: now(), inwardOn: null } : null });
        if (input.kind === 'MTM' && input.fabricId) { const o = db.customerOrders[0]; const f = db.fabrics.find(x => x.id === input.fabricId);
          if (f) f.reservedMetres = round2(f.reservedMetres + orderMetres(o)); }   // Enigma reserves on punch; so do we
        /* the display piece is not shelf stock — selling it leaves the window at −1, not the shelf */
        if (input.kind === 'RTW' && input.optionId && input.size && !input.soldDisplay) { const o = db.options.find(x => x.id === input.optionId); if (o) o.stockBySize[input.size] = Math.max(0, (o.stockBySize[input.size] ?? 0) - input.qty); }
      }, input.kind === 'MTM' ? `Punched. ${round2(consumptionFor(1.6) * input.qty)} m reserved — every store's saleable number just moved.` : input.soldDisplay ? 'Punched from the window. This store now owes itself a display piece — it is on the asks list.' : 'Punched. Stock for that size is off the shelf count.');
      return id;
    },
    /* ---------- MTM production ---------- */
    setOrderTag(id, tag) { touch(db => { const o = (db.customerOrders ?? []).find(x => x.id === id); if (o) { o.tag = tag; if (tag === 'urgent') o.promisedOn = iso(addDays(new Date(o.punchedOn), 2)); } }, 'Tag set.'); },
    editOrderSheet(id, patch, note, who = 'unit') {
      const me = PEOPLE.find(p => p.id === get().personId)!;
      touch(db => {
        const o = (db.customerOrders ?? []).find(x => x.id === id); if (!o) return;
        const mode = sheetEditMode(o, who);
        if (mode === 'closed') return;
        /* once production has started only a logistics remark may change */
        if (mode === 'logistics') patch = { logisticComment: patch.logisticComment };
        if (mode === 'remarks') patch = { remarks: patch.remarks };
        const changes: { field: string; from: string; to: string }[] = [];
        const note2 = (field: string, from: unknown, to: unknown) => { if (to != null && String(to) !== String(from)) changes.push({ field, from: String(from ?? '—'), to: String(to) }); };
        /* the cloth already taken off the shelf for this order, before any edit —
           whatever moves below, the reservation has to follow it */
        const heldBefore = o.kind === 'MTM' ? orderMetres(o) : 0;
        const fabricBefore = o.fabricId;
        if (patch.fabricId && patch.fabricId !== o.fabricId) { const f = db.fabrics.find(x => x.id === patch.fabricId);
          note2('Fabric', o.styleName, f?.name); if (f) { o.fabricId = f.id; o.styleName = f.name; o.consumptionM = consumptionFor(f.family === 'Linen' ? 1.85 : 1.6); } }
        note2('Fit', o.fit, patch.fit); if (patch.fit) o.fit = patch.fit;
        note2('Quantity', o.qty, patch.qty); if (patch.qty) o.qty = patch.qty;
        if (o.kind === 'MTM' && o.stage !== 'in-transit' && !MTM_SPENT.includes(o.stage)) {
          const held = orderMetres(o);
          if (fabricBefore !== o.fabricId || held !== heldBefore) {
            const oldF = db.fabrics.find(x => x.id === fabricBefore); if (oldF) oldF.reservedMetres = Math.max(0, round2(oldF.reservedMetres - heldBefore));
            const newF = db.fabrics.find(x => x.id === o.fabricId); if (newF) newF.reservedMetres = round2(newF.reservedMetres + held);
          }
        }
        note2('Tag', o.tag, patch.tag); if (patch.tag) { o.tag = patch.tag; if (patch.tag === 'urgent') o.promisedOn = iso(addDays(new Date(o.punchedOn), 2)); }
        note2('Remarks', o.remarks, patch.remarks); if (patch.remarks != null) o.remarks = patch.remarks;
        note2('Comment for shipping', o.logisticComment ?? '', patch.logisticComment); if (patch.logisticComment != null) o.logisticComment = patch.logisticComment;
        if (patch.spec && o.spec) (Object.keys(patch.spec) as SheetOptionKey[]).forEach(k => { note2(SHEET_LABEL[k] ?? k, o.spec![k], patch.spec![k]); if (patch.spec![k]) o.spec![k] = patch.spec![k]!; });
        if (patch.measurements && o.measurements) (Object.keys(patch.measurements) as MeasureKey[]).forEach(k => { const v = patch.measurements![k]; if (v != null && v !== o.measurements![k]) { note2(SHEET_LABEL[k] ?? k, o.measurements![k], v); o.measurements![k] = v; } });
        if (patch.pattern && o.pattern) (Object.keys(patch.pattern) as (keyof PatternFlags)[]).forEach(k => { const v = patch.pattern![k]; if (v != null && v !== o.pattern![k]) { note2(SHEET_LABEL[k] ?? k, o.pattern![k] ? 'Yes' : 'No', v ? 'Yes' : 'No'); o.pattern![k] = v; } });
        if (changes.length === 0) return;
        o.revisions = o.revisions ?? [];
        o.revisions.push({ rev: o.revisions.length + 1, at: now(), by: me.name, role: me.role, note, changes, reprint: mode === 'amend' });
      }, 'Order sheet updated — the change is on the record with your name and the time.');
    },
    markChangeSeen(orderIds) { touch(db => orderIds.forEach(id => { const o = (db.customerOrders ?? []).find(x => x.id === id); if (o) o.changeSeenOn = now(); }), `Acknowledged — ${orderIds.length} change${orderIds.length === 1 ? '' : 's'} taken into the plan.`); },
    markFactoryTold(orderIds) { touch(db => orderIds.forEach(id => { const o = (db.customerOrders ?? []).find(x => x.id === id); if (o) { o.changeToldFactoryOn = now(); o.changeSeenOn = now(); } }), `Logged — the factory has been told. It is on the record, not only on the call.`); },

    unplanOrders(orderIds, note) {
      touch(db => orderIds.forEach(id => { const o = (db.customerOrders ?? []).find(x => x.id === id); if (!o || o.stage !== 'planned') return;
        const pl = (db.plans ?? []).find(p => p.id === o.planId); if (pl) pl.orderIds = pl.orderIds.filter(x => x !== id);
        o.planId = null; o.factoryId = null; o.stage = 'pp'; o.scans = o.scans.filter(sc => sc.stage !== 'planned');
        o.revisions = o.revisions ?? []; o.revisions.push({ rev: o.revisions.length + 1, at: now(), by: who(), role: get().role, note: note || 'Pulled back to PP', changes: [{ field:'Plan', from:'planned', to:'back in PP' }], reprint: false });
      }), `Pulled back to PP. The factory's headroom is free again and the store can edit the sheet.`);
    },
    reissueSheet(orderIds) { touch(db => orderIds.forEach(id => { const o = (db.customerOrders ?? []).find(x => x.id === id); if (o) o.revisions.forEach(r => (r.reprint = false)); }), 'Amended sheet re-issued — the factory is working to the new revision.'); },
    submitPlan(factoryId, orderIds, force = false) {
      const id = `${factoryId}-${Date.now().toString(36)}`;
      const room = factoryLoadOf(get().db, factoryId).headroom;
      if (orderIds.length > room && !force) { get().toast(`${orderIds.length} pieces is past ${get().db.vendors.find(v => v.id === factoryId)?.name}'s capacity — room for ${room} today. Send ${room}, or force the rest through on the record.`, 'warn'); return ''; }
      const over = Math.max(0, orderIds.length - room);
      touch(db => {
        db.plans = db.plans ?? [];
        const planNo = `#${41300 + db.plans.length}`;
        db.plans.unshift({ id, planNo, factoryId, category: 'Shirts', createdOn: now(), closedOn: null, orderIds, forcedOver: over || null, forcedBy: over ? who() : null });
        orderIds.forEach(oid => { const o = (db.customerOrders ?? []).find(x => x.id === oid); if (!o) return; o.stage = 'planned'; o.planId = id; o.factoryId = factoryId; o.scans.push({ stage:'planned', at: now(), by: who() }); });
      }, over ? `Forced: ${orderIds.length} sent to ${get().db.vendors.find(v => v.id === factoryId)?.name} — ${over} past today's capacity, and it is on the plan with your name.` : `Plan submitted to ${get().db.vendors.find(v => v.id === factoryId)?.name} — ${orderIds.length} order sheet${orderIds.length === 1 ? '' : 's'} to print and cut.`, over ? 'warn' : 'ok');
      return id;
    },
    receiveRound(factoryId, round) {
      const fname = get().db.vendors.find(v => v.id === factoryId)?.name ?? 'factory';
      if (round.received.length) get().scanOrders(round.received, 'rts');
      touch(db => {
        round.short.forEach(id => { const o = (db.customerOrders ?? []).find(x => x.id === id); if (!o) return;
          o.receiving = { shortOn: now(), rejected: o.receiving?.rejected ?? [] }; });
        round.rejected.forEach(({ id, reason }) => { const o = (db.customerOrders ?? []).find(x => x.id === id); if (!o) return;
          o.stage = 'in-factory'; o.scans.push({ stage: 'in-factory', at: now(), by: who() });
          o.receiving = { shortOn: null, rejected: [...(o.receiving?.rejected ?? []), { on: now(), reason, by: who() }] };
          o.remarks = `${o.remarks ? o.remarks + ' · ' : ''}turned back at the unit: ${reason}`; });
        round.received.forEach(id => { const o = (db.customerOrders ?? []).find(x => x.id === id); if (o?.receiving?.shortOn) o.receiving = { ...o.receiving, shortOn: null }; });
        if (round.vehicle || round.note) { const g = (db.grns ?? []).find(x => x.kind === 'mtm-round' && x.ref.includes(fname) && x.receivedOn.slice(0, 10) === now().slice(0, 10)); if (g) g.remarks = [g.remarks, round.vehicle && `vehicle ${round.vehicle}`, round.note].filter(Boolean).join(' · '); }
      }, `${fname}: ${round.received.length} received${round.short.length ? ` · ${round.short.length} not on the vehicle` : ''}${round.rejected.length ? ` · ${round.rejected.length} turned back` : ''}.`);
    },
    scanOrders(orderIds, stage) {
      /* a planned piece leaves for the factory only once CAD, cutting, fusing and compiling are done */
      if (stage === 'in-transit') { const db0 = get().db; const held = orderIds.filter(id => { const o = (db0.customerOrders ?? []).find(x => x.id === id); return o && o.stage === 'planned' && !prepOf(o).ready; });
        if (held.length) { orderIds = orderIds.filter(id => !held.includes(id)); if (!orderIds.length) { get().toast(`Not yet: ${held.length} piece${held.length === 1 ? ' is' : 's are'} still in pre-production (CAD, cutting, fusing or compiling).`, 'warn'); return; } } }
      touch(db => { if (stage === 'rts') { const os = orderIds.map(oid => (db.customerOrders ?? []).find(x => x.id === oid)).filter((x): x is CustomerOrder => !!x);
          const byF = new Map<string | null, CustomerOrder[]>(); os.forEach(o => byF.set(o.factoryId, [...(byF.get(o.factoryId) ?? []), o]));
          byF.forEach((list, fid) => grn(db, { kind:'mtm-round', ref: `round · ${db.vendors.find(v => v.id === fid)?.name ?? 'factory'}`, refLabel: `${list.length} finished MTM piece${list.length === 1 ? '' : 's'} · ${list.slice(0, 3).map(o => o.orderNo).join(', ')}${list.length > 3 ? '…' : ''}`, vendorId: fid, qty: list.length, unit:'pc', rejected: 0, remarks: '' })); }
        orderIds.forEach(oid => { const o = (db.customerOrders ?? []).find(x => x.id === oid); if (!o) return;
        o.stage = stage; o.scans.push({ stage, at: now(), by: who() });
        /* Enigma deducts the order sheet's metres at the in-production scan; so do we */
        if (stage === 'in-transit' && o.fabricId && o.consumptionM) { const m = orderMetres(o); const f = db.fabrics.find(x => x.id === o.fabricId);
          if (f) { f.stockMetres = Math.max(0, round2(f.stockMetres - m)); f.reservedMetres = Math.max(0, round2(f.reservedMetres - m)); } }
      }); }, stage === 'in-transit' ? `Scanned out. ${orderIds.length} piece${orderIds.length === 1 ? '' : 's'} in transit — fabric deducted from inventory.` : stage === 'in-factory' ? 'Scanned in at the factory.' : stage === 'out-factory' ? 'Marked ready.' : stage === 'rts' ? 'Back at the production unit.' : stage === 'dispatched' ? 'Dispatched — the shipping table just moved.' : 'Saved.');
    },
    closePlan(planId) { touch(db => { const pl = (db.plans ?? []).find(x => x.id === planId); if (pl) pl.closedOn = now(); }, 'Plan closed.'); },
    addVendor(v) {
      const id = `v-${Date.now().toString(36)}`;
      touch(db => { db.vendors.push({ id, name: v.name, kind: v.kind, location: v.location, region: v.region, leadDays: v.leadDays, onTimeRate: 1, moq: v.moq, blockWindowDays: 45, enigma: v.enigma }); }, `${v.name} added — the same fields Enigma's Add Vendor form takes.`);
      return id;
    },
    saveDbVendor(id, f) {
      const vid = id ?? `v-${Date.now().toString(36)}`;
      touch(db => { const v = db.vendors.find(x => x.id === vid);
        if (v) Object.assign(v, f); else db.vendors.push({ id: vid, onTimeRate: 1, blockWindowDays: f.kind.endsWith('mill') ? 45 : 0, ...f }); },
        id ? `${f.name} saved.` : `${f.name} added to the database.`);
      return vid;
    },
    updateVendor(id, patch) {
      touch(db => { const v = db.vendors.find(x => x.id === id); if (!v) return;
        if (patch.corporate) db.vendors.forEach(x => { if (x.id !== id) x.corporate = false; });
        if (patch.urgentReserve) db.vendors.forEach(x => { if (x.id !== id) x.urgentReserve = false; });
        Object.assign(v, patch); }, 'Factory master saved — the allocation rules use it from the next draft.');
    },
    raiseExtraFabric(input) {
      touch(db => { const o = (db.customerOrders ?? []).find(x => x.id === input.orderId); if (!o || !o.fabricId || !o.factoryId) return;
        db.extraFabric = db.extraFabric ?? [];
        db.extraFabric.unshift({ ...input, id:`xf-${Date.now().toString(36)}`, fabricId: o.fabricId, factoryId: o.factoryId, planId: o.planId ?? null, raisedBy: who(), raisedOn: now(), status:'requested', decidedOn: null });
      }, 'Asked. It is on the production unit\'s Extra material queue: no email, no phone call.');
    },
    confirmOrder(id, note) {
      touch(db => { const o = (db.customerOrders ?? []).find(x => x.id === id); if (!o || !o.preConfirmed) return;
        o.remarks = `${o.remarks ? o.remarks + ' · ' : ''}Confirmed (${o.preConfirmed.reason.toLowerCase()} cleared)${note ? `: ${note}` : ''}`;
        o.preConfirmed = null; o.confirmedOn = now(); o.confirmedBy = who(); }, 'Confirmed: the order joins the planning queue.');
    },
    prepTake(orderIds, step) {
      touch(db => orderIds.forEach(id => { const o = (db.customerOrders ?? []).find(x => x.id === id); if (!o) return;
        o.prep = o.prep ?? {}; if (!o.prep[step]) { o.prep[step] = { takenBy: who(), takenOn: now(), doneBy: null, doneOn: null, remark: null }; logPrep(o, step, 'taken up'); } }),
        `${orderIds.length} order${orderIds.length === 1 ? '' : 's'} taken up: your name is on ${orderIds.length === 1 ? 'it' : 'them'}.`);
    },
    prepDone(orderIds, step, remark) {
      touch(db => orderIds.forEach(id => { const o = (db.customerOrders ?? []).find(x => x.id === id); if (!o) return;
        o.prep = o.prep ?? {}; const e = o.prep[step] ?? { takenBy: who(), takenOn: now(), doneBy: null, doneOn: null, remark: null };
        if (!o.prep[step]) logPrep(o, step, 'taken up');
        e.doneBy = who(); e.doneOn = now(); e.remark = remark || null; o.prep[step] = e; logPrep(o, step, 'done', remark || null);
        /* compiling approves the bundle, and with it the contrast fabric: a little of another fabric, off the physical stock */
        if (step === 'compiling') (o.contrast ?? []).filter(c => !c.approvedOn).forEach(c => { const f = db.fabrics.find(x => x.id === c.fabricId); c.approvedOn = now(); c.approvedBy = who();
          if (f) { f.stockMetres = Math.max(0, round2(f.stockMetres - c.metres)); f.transactions = [{ on: now(), orderNo: o.orderNo, poId: null, type: 'ISSUE', by: who(), warehouse: f.inventory?.warehouse ?? 'Dadar unit', bin: f.inventory?.bins[0]?.bin ?? null, reason: 'Contrast fabric', desc: `${c.part} on ${o.orderNo}`, metres: -c.metres }, ...(f.transactions ?? [])]; } });
      }), step === 'compiling' ? 'Compiled and approved: contrast fabric deducted from physical stock; the bundle can leave for the factory.' : 'Done: the next team sees it.');
    },
    prepBlock(orderIds, step, reason) {
      touch(db => orderIds.forEach(id => { const o = (db.customerOrders ?? []).find(x => x.id === id); if (!o) return;
        o.prepBlocked = o.prepBlocked ?? {};
        if (reason) { o.prepBlocked[step] = { reason, by: who(), on: now() }; logPrep(o, step, 'blocked', reason); }
        else if (o.prepBlocked[step]) { delete o.prepBlocked[step]; logPrep(o, step, 'unblocked'); } }),
        reason ? `${orderIds.length} blocked: production sees why.` : `${orderIds.length} unblocked: back in the queue.`, reason ? 'warn' : 'ok');
    },
    uploadCad(orderId, fileName) {
      touch(db => { const o = (db.customerOrders ?? []).find(x => x.id === orderId); if (!o) return;
        o.cadFile = { name: fileName, by: who(), on: now() }; logPrep(o, 'cad', 'CAD file uploaded', fileName); }, `CAD file ${fileName} uploaded on the order.`);
    },
    addContrast(orderId, fabricId, part, metres) {
      touch(db => { const o = (db.customerOrders ?? []).find(x => x.id === orderId); if (!o || !metres) return;
        o.contrast = [...(o.contrast ?? []), { id: `ct-${Date.now().toString(36)}`, fabricId, part, metres, approvedOn: null, approvedBy: null }]; }, 'Contrast fabric added: deducted when compiling approves.');
    },
    routeExtraFabricPo(id, step, poNo) {
      let msg = '';
      const run = (db: Db) => { const r = (db.extraFabric ?? []).find(x => x.id === id); if (!r) return;
        const f = db.fabrics.find(x => x.id === r.fabricId); const bespoke = f?.bucket === 'BESPOKE';
        /* alteration cloth on a fabric the shelf covers: Shravani's approval issues it from stock, no mill PO */
        const fromShelf = !bespoke && !!f && f.stockMetres - f.reservedMetres >= r.metres;
        if (step === 'hand') { r.status = 'po-needed'; r.po = { handedOn: now(), by: who(), poNo: null, raisedOn: null, clothInOn: null }; msg = 'With Shravani to approve.'; }
        if (step === 'raised' && r.po) {
          if (fromShelf && f) { r.po.raisedOn = now(); r.status = 'approved'; r.decidedOn = now();
            f.stockMetres = Math.max(0, round2(f.stockMetres - r.metres));
            f.transactions = [{ on: now(), orderNo: (db.customerOrders ?? []).find(o => o.id === r.orderId)?.orderNo ?? '', poId: null, type: 'ISSUE', by: who(), warehouse: f.inventory?.warehouse ?? 'Dadar unit', bin: f.inventory?.bins[0]?.bin ?? null, reason: r.source === 'alteration' ? 'Alteration fabric' : 'Extra fabric', desc: `${r.panel}, ${r.metres} m`, metres: -r.metres }, ...(f.transactions ?? [])];
            msg = `Approved by Shravani: ${r.metres} m deducted from physical stock.`; }
          /* Shravani approves and arranges the cloth herself (6 Nov 2026) */
          else { void poNo; r.po.raisedOn = now(); msg = 'Approved by Shravani: she arranges the cloth.'; } }
        /* bespoke cloth is never BSC's inventory: it arrives for the order and goes straight to it */
        if (step === 'cloth-in' && r.po) { r.po.clothInOn = now(); r.status = 'requested';
          if (f && !bespoke) f.stockMetres = round2(f.stockMetres + r.metres);
          msg = bespoke ? 'Cloth in: bespoke, not booked to inventory; back with production to approve.' : 'Cloth in: the request is back with production to approve.'; }
      };
      run(structuredClone(get().db));   // dry run for the toast wording
      touch(run, msg);
    },
    decideExtraFabric(id, status, reason) {
      touch(db => { const r = (db.extraFabric ?? []).find(x => x.id === id); if (!r) return;
        const wasLive = r.status === 'requested';
        /* nothing on the shelf to give: a normal ask cannot be approved until stock is in (or Shravani approves and arranges the cloth) */
        /* a trim ask: the trim's own shelf, in pieces; nothing to give means no approval (trims are bought by head office) */
        const trim = r.material === 'trim' ? (db.trims ?? []).find(t => t.id === r.trimId) : null;
        if (status === 'approved' && wasLive && r.material === 'trim') { if (!trim || trimCoverageOf(db, trim).available < (r.qty ?? 0)) return; }
        else if (status === 'approved' && wasLive) { const f0 = db.fabrics.find(x => x.id === r.fabricId); if (f0 && f0.bucket !== 'BESPOKE' && f0.stockMetres - f0.reservedMetres < r.metres) return; }
        if (status === 'declined') r.declineReason = (reason ?? '').trim() || null;
        r.status = status; r.decidedOn = r.decidedOn ?? now();
        /* approval is the inventory event — the metres leave the shelf the moment the production unit says yes */
        /* bespoke cloth is not kept in inventory, so there is nothing to deduct */
        if (status === 'approved' && wasLive && trim) trim.stock = Math.max(0, trim.stock - (r.qty ?? 0));
        else if (status === 'approved' && wasLive) { const f = db.fabrics.find(x => x.id === r.fabricId); if (f && f.bucket !== 'BESPOKE') f.stockMetres = Math.max(0, Math.round((f.stockMetres - r.metres) * 100) / 100); }
      }, status === 'approved' ? 'Approved: stock deducted, the material goes to the factory.' : status === 'declined' ? 'Declined — the reason goes to the factory.' : 'Marked sent to the factory.', status === 'declined' ? 'warn' : 'ok');
    },

    reportMillStock(fabricId, available, metres) { touch(db => { const f = db.fabrics.find(x => x.id === fabricId); if (f) { f.millAvailable = available; if (metres != null) f.millStockMetres = metres; else if (!available) f.millStockMetres = 0; f.millReportedAt = now(); if (!available) f.onHold = true; if (available && f.onHold) f.onHold = false; } }, available ? `Mill stock updated${metres != null ? ` — ${metres} m` : ''} — orderable.` : 'Reported sold out at the mill — switched off on Shopify and in stores.', available ? 'ok' : 'warn'); },
    inwardBespoke(code) {
      const c = code.trim().toUpperCase();
      const o = (get().db.customerOrders ?? []).find(x => x.bespoke && x.bespoke.code.toUpperCase() === c && !x.bespoke.inwardOn);
      if (!o) { get().toast(`No open bespoke order carries code ${c}.`, 'warn'); return { ok: false }; }
      touch(db => { const x = (db.customerOrders ?? []).find(y => y.id === o.id)!; x.bespoke!.inwardOn = now(); if (x.stage === 'punched') x.stage = 'pp'; x.scans.push({ stage:'pp', at: now(), by: who() }); const fb = db.fabrics.find(f => f.id === x.fabricId); grn(db, { kind:'bespoke-parcel', ref: c, refLabel: `${fb?.name ?? 'bespoke fabric'} · ${x.orderNo}`, vendorId: fb?.vendorId ?? null, qty: x.consumptionM ?? 0, unit:'m', rejected: 0, remarks: '' }); }, `${c} → ${o.orderNo}. Inwarded — planning can see it now.`);
      return { ok: true, orderNo: o.orderNo };
    },
    callBespokeFabric(orderIds) { touch(db => orderIds.forEach(id => { const o = (db.customerOrders ?? []).find(x => x.id === id); if (o?.bespoke && !o.bespoke.requestedOn) o.bespoke.requestedOn = now(); }), `Request sent to the mill${orderIds.length > 1 ? 's' : ''} with ${orderIds.length} code${orderIds.length === 1 ? '' : 's'} — the parcels will match themselves.`); },
    setFabricBucket(fabricId, bucket, note) {
      touch(db => { const f = db.fabrics.find(x => x.id === fabricId); if (!f) return; f.bucket = bucket;
        if (bucket === 'CORE') { if (f.thresholdMetres < 20) f.thresholdMetres = 40; f.promotedOn = now(); f.coreBlock = null; }   // core needs a floor Enigma can fire on — and a mill that keeps weaving it
        else { f.promotedOn = null; }
        void note; },
        bucket === 'CORE' ? 'Promoted to core — Enigma\'s auto-PO now applies. Sourcing still has to agree a supply block with the mill.' : 'Moved back to non-core — sells out once, the slot is refilled with a new fabric.');
    },
    agreeCoreBlock(fabricId, until, metresPerMonth, via, note) {
      touch(db => { const f = db.fabrics.find(x => x.id === fabricId); if (!f) return; f.coreBlock = { agreedOn: now(), until, metresPerMonth, via, by: who(), note }; },
        `Supply block agreed with the mill until ${new Date(until).toLocaleDateString('en-IN', { month:'short', year:'2-digit' })} — the auto-PO has something to draw on.`);
    },
    endCoreBlock(fabricId) { touch(db => { const f = db.fabrics.find(x => x.id === fabricId); if (f) f.coreBlock = null; }, 'Supply block ended — the mill is free to drop the article.', 'warn'); },
    confirmFabricPo(id, expectedOn, remark) { touch(db => { const p = (db.fabricPos ?? []).find(x => x.id === id); if (!p) return; p.vendorConfirmedOn = now(); p.vendorConfirmedBy = who(); if (expectedOn) p.expectedOn = expectedOn; if (remark) p.remark = remark; }, 'Mill confirmed — the incoming metres are real cover now.'); },
    remarkFabricPo(id, expectedOn, remark) { touch(db => { const p = (db.fabricPos ?? []).find(x => x.id === id); if (!p) return; if (expectedOn) p.expectedOn = expectedOn; p.remark = remark; }, expectedOn ? 'New date and remark saved.' : 'Remark saved.'); },
    receiveFabricPo(id) { touch(db => { const p = (db.fabricPos ?? []).find(x => x.id === id); if (!p || p.receivedOn) return; p.receivedOn = now(); const fb = db.fabrics.find(x => x.id === p.fabricId); grn(db, { kind:'fabric', ref: p.poNo, refLabel: fb?.name ?? p.fabricId, vendorId: p.vendorId, qty: p.metres, unit:'m', rejected: 0, remarks: p.remark }); const f = db.fabrics.find(x => x.id === p.fabricId); if (f) { f.stockMetres = Math.round((f.stockMetres + p.metres) * 100) / 100; f.incomingMetres = Math.max(0, Math.round(((f.incomingMetres ?? 0) - p.metres) * 100) / 100); } }, 'GRN done — the metres moved from incoming to the shelf.'); },
    updateFabricPoReceiving(id, metres, close, shrinkPct) {
      touch(db => { const p = (db.fabricPos ?? []).find(x => x.id === id); if (!p || p.closedOn) return;
        { const fx = db.fabrics.find(x => x.id === p.fabricId); if (fx?.attrs?.washed && shrinkPct != null) fx.attrs.washShrinkagePct = shrinkPct; }
        const m = Math.max(0, Math.min(metres, p.metres - (p.receivedMetres ?? 0)));
        const f = db.fabrics.find(x => x.id === p.fabricId);
        if (m > 0) { p.receivedMetres = Math.round(((p.receivedMetres ?? 0) + m) * 100) / 100; p.receipts = [...(p.receipts ?? []), { on: now(), metres: m, by: who() }];
          grn(db, { kind:'fabric', ref: p.poNo, refLabel: f?.name ?? p.fabricId, vendorId: p.vendorId, qty: m, unit:'m', rejected: 0, remarks: p.remark });
          if (f) { const shrink = f.attrs?.washed ? (f.attrs.washShrinkagePct ?? 0) : 0; const usable = round2(m * (1 - shrink / 100));
            f.stockMetres = Math.round((f.stockMetres + usable) * 100) / 100; f.incomingMetres = Math.max(0, Math.round(((f.incomingMetres ?? 0) - m) * 100) / 100);
            /* washed cloth shrinks: the GRN keeps what arrived, the shelf keeps what can be cut (21 Oct 2026; who records it is still to settle with Parag) */
            if (shrink > 0) f.transactions = [{ on: now(), orderNo: null, poId: p.poNo, type: 'WASH', by: who(), warehouse: f.inventory?.warehouse ?? 'Dadar unit', bin: f.inventory?.bins[0]?.bin ?? null, reason: 'Washing shrinkage', desc: `${m} m received, ${shrink}% shrinkage, ${usable} m usable`, metres: -round2(m - usable) }, ...(f.transactions ?? [])]; } }
        const pending = p.metres - (p.receivedMetres ?? 0);
        if (pending <= 0 || close) { p.closedOn = now(); p.receivedOn = p.receivedOn ?? now(); p.closedShort = pending > 0; if (close && pending > 0 && f) f.incomingMetres = Math.max(0, Math.round(((f.incomingMetres ?? 0) - pending) * 100) / 100); }
      }, close ? 'Receiving line closed.' : metres > 0 ? `${metres} m received — the metres moved from incoming to the shelf.` : 'Nothing received.');
    },
    receiveFabricGrn(fabricId, metres) {
      touch(db => { const f = db.fabrics.find(x => x.id === fabricId); if (!f) return; const m = metres ?? f.incomingMetres ?? 0; grn(db, { kind:'fabric', ref: f.code, refLabel: f.name, vendorId: f.vendorId, qty: m, unit:'m', rejected: 0, remarks: '' }); f.stockMetres = Math.round((f.stockMetres + m) * 100) / 100; f.incomingMetres = Math.max(0, Math.round(((f.incomingMetres ?? 0) - m) * 100) / 100); },
        'GRN done — the metres moved from incoming to the shelf. Saleable just went up in every store.');
    },
    saveMillStock(updates, millId) {
      touch(db => {
        updates.forEach(u => { const f = db.fabrics.find(x => x.id === u.fabricId); if (!f) return; f.millStockMetres = u.metres; f.millAvailable = u.metres > 0; f.millReportedAt = now(); if (u.metres <= 0) f.onHold = true; else if (f.onHold) f.onHold = false; });
        /* everything else from this mill counts as reported unchanged today */
        db.fabrics.filter(f => f.bucket === 'BESPOKE' && f.vendorId === millId).forEach(f => { f.millReportedAt = now(); });
      }, `${updates.length} fabric${updates.length === 1 ? '' : 's'} changed · ${get().db.vendors.find(v => v.id === millId)?.name} reported for today.`);
    },
    importMillSheet(millId, text) {
      /* one line per fabric: "<code or name> ... <qty | in stock | out | 0 | OOS>" — whatever the mill's sheet says, pasted */
      let n = 0;
      touch(db => {
        const mine = db.fabrics.filter(f => f.bucket === 'BESPOKE' && f.vendorId === millId);
        text.split(/\r?\n/).forEach(line => {
          const l = line.trim(); if (!l) return;
          const f = mine.find(x => l.toUpperCase().includes(x.code.toUpperCase()) || l.toLowerCase().includes(x.name.toLowerCase()));
          if (!f) return;
          const tail = l.replace(new RegExp(f.code, 'i'), '').replace(new RegExp(f.name, 'i'), '');
          const num = tail.match(/(\d+(?:\.\d+)?)\s*(m|mtr|mtrs|metres|meters)?\b/i);
          const metres = num ? Number(num[1]) : null;
          const out = /\b(out|oos|sold\s*out|nil|no)\b/i.test(tail) || metres === 0;
          f.millAvailable = !out; f.millStockMetres = out ? 0 : (metres ?? f.millStockMetres); f.millReportedAt = now(); if (out) f.onHold = true; else if (f.onHold) f.onHold = false; n++;
        });
      }, n ? `${n} fabric${n === 1 ? '' : 's'} updated from the mill's sheet.` : 'Nothing matched — the sheet needs the fabric code or name on each line.', n ? 'ok' : 'warn');
      return n;
    },
    fulfilOrder(id) {
      touch(db => { const o = (db.customerOrders ?? []).find(x => x.id === id); if (!o) return;
        const nextStage = o.stage === 'punched' ? 'dispatched' : 'delivered';
        o.stage = nextStage; o.scans.push({ stage: nextStage, at: now(), by: who() });
      }, 'Moved.');
    },
    askSwatchBooks(kind, copies, reason) {
      const storeId = get().storeId;
      touch(db => { db.bookRequests = db.bookRequests ?? []; db.bookRequests.unshift({ id:`bkr-${Date.now().toString(36)}`, storeId, kind, copies, reason, status:'requested', askedOn: now(), by: who(), decidedOn: null, note:'', bookId: null }); },
        `Asked the unit for ${copies} ${kind} book${copies > 1 ? 's' : ''}. Shravani sees it on her list.`);
    },
    answerBookRequest(id, decision, note) {
      touch(db => { const r = (db.bookRequests ?? []).find(x => x.id === id); if (!r || r.status !== 'requested') return;
        r.status = decision; r.decidedOn = now(); r.note = note ?? '';
        if (decision === 'shipped') { db.swatchBooks = db.swatchBooks ?? []; const bid = `bk-${Date.now().toString(36)}`; db.swatchBooks.unshift({ id: bid, storeId: r.storeId, kind: r.kind, edition:'AW26', copies: r.copies, from: r.kind === 'BESPOKE' ? (db.vendors.find(v => v.kind.endsWith('mill'))?.id ?? 'unit') : 'unit', dispatchedOn: now(), receivedOn: null, trackingNo: null }); r.bookId = bid; }
      }, decision === 'shipped' ? 'Books dispatched — the store will confirm when they land.' : 'Declined — the store sees why.');
    },
    dispatchSwatchBook(storeId, kind, copies, from) {
      touch(db => { db.swatchBooks = db.swatchBooks ?? []; db.swatchBooks.unshift({ id:`bk-${Date.now().toString(36)}`, storeId, kind, edition: 'AW26', copies, from, dispatchedOn: now(), receivedOn: null, trackingNo: null }); }, `${kind} book${copies > 1 ? 's' : ''} dispatched — the store has a receipt to confirm.`);
    },
    receiveSwatchBook(id) { touch(db => { const b = (db.swatchBooks ?? []).find(x => x.id === id); if (b) b.receivedOn = now(); }, 'Confirmed — head office can see the book is on your floor.'); },
    reviseShipBy(moves, reason) {
      const to = new Map(moves.map(m => [m.id, m.to]));
      const n = (get().db.customerOrders ?? []).filter(o => to.has(o.id) && o.promisedOn !== to.get(o.id)).length;
      touch(db => { (db.customerOrders ?? []).forEach(o => { const d = to.get(o.id); if (!d || o.promisedOn === d) return;
        o.promiseRevisions = [...(o.promiseRevisions ?? []), { at: now(), by: who(), from: o.promisedOn, to: d, reason }]; o.promisedOn = d; }); },
        `Ship-by moved on ${n} piece${n === 1 ? '' : 's'} · the store${n === 1 ? '' : 's'} can see the new date and why.`);
    },
    advanceOrder(id) { touch(db => { const o = (db.customerOrders ?? []).find(x => x.id === id); if (!o) return; if (o.stage === 'ready' && o.hemLength != null && o.kind === 'RTW') o.stage = 'hemming'; else o.stage = ORDER_STAGE_NEXT[o.stage] as CustomerOrder['stage']; }, 'Moved.'); },
    cancelOrder(id) { touch(db => { const o = (db.customerOrders ?? []).find(x => x.id === id); if (!o) return; o.stage = 'cancelled';
      /* cloth already cut and gone (scanned out) is spent, not reserved — releasing it again would invent metres */
      if (o.kind === 'MTM' && o.fabricId && !MTM_SPENT.includes(o.stage)) { const f = db.fabrics.find(x => x.id === o.fabricId); if (f) f.reservedMetres = Math.max(0, round2(f.reservedMetres - orderMetres(o))); } }, 'Cancelled — reservation released.', 'warn'); },
    requestStock(input) { touch(db => { db.stockRequests = db.stockRequests ?? []; db.stockRequests.unshift({ ...input, id: `sr-${Date.now().toString(36)}`, toStoreId: get().storeId, requestedOn: now(), status: 'requested' }); }, 'Asked. It is on their Today until they answer.'); },
    respondStockRequest(id, status) {
      touch(db => { const q = (db.stockRequests ?? []).find(x => x.id === id); if (!q) return; q.status = status; }, status === 'declined' ? 'Declined — they will see it and ask elsewhere.' : status === 'shipped' ? 'Marked shipped.' : status === 'received' ? 'Received. Both counts moved.' : 'Accepted — ship it when packed.', status === 'declined' ? 'warn' : 'ok');
    },
    advanceReturn(id) {
      const NEXT: Record<string, typeof SEED.returns[number]['stage']> = { raised:'at-factory', 'at-factory':'back-at-store', 'back-at-store':'refunded', refunded:'closed', closed:'closed' };
      touch(db => { const r = db.returns.find(x => x.id === id); if (r) r.stage = NEXT[r.stage]; }, 'Return moved to the next stage.');
    },
  };
}, {
  name: 'bsc-plm-v1',
  version: SEED_VERSION,
  /* 18 Nov 2026: a browser's storage holds about 5 MB per site. A save that does not fit is skipped instead of crashing the app */
  storage: createJSONStorage(() => ({
    getItem: k => { try { return localStorage.getItem(k); } catch { return null; } },
    setItem: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { if (!saveWarned) { saveWarned = true; console.warn('BSC PLM: the demo data is too large for this browser\'s storage; changes last until the page is reloaded.', e); } } },
    removeItem: k => { try { localStorage.removeItem(k); } catch { /* storage off */ } },
  })),
  /* the saved data lays over the sample data, so anything not saved (the MTM customer orders on the RTW edition) comes from the sample */
  merge: (persisted, current) => { const p = (persisted ?? {}) as Partial<AppState>; return { ...current, ...p, db: p.db ? { ...current.db, ...p.db } : current.db } as AppState; },
  /* A record shape change resets the demo data rather than rendering half-formed rows. */
  migrate: (persisted, version) => {
    const p = persisted as Partial<AppState>;
    /* the store list changed to the sheets' own — a remembered store or person that no longer exists falls back */
    const storeId = STORES.some(s => s.id === p.storeId) ? p.storeId : 'plh';
    /* role and person are one fact in two fields — a fallback that changes the
       person has to change the role with it, or comments are signed by the wrong team */
    const found = PEOPLE.find(x => x.id === p.personId) ?? PEOPLE.find(x => x.role === p.role) ?? PEOPLE[0];
    /* the RTW edition has no store, MTM desks or warehouse: a person saved from another edition falls back to category */
    const RTW_ROLES = ['owner', 'design', 'sourcing', 'production', 'qc', 'merchandiser', 'hod', 'finance', 'warehouse'];
    const person = RTW_ONLY && !RTW_ROLES.includes(found.role) ? (PEOPLE.find(x => x.id === 'kunal') ?? found) : found;
    /* v100: the plain, quiet view is the default — explainers and example strips are opt-in from Demo settings */
    const settings = { ppFreezeHours: 2, ...(p.settings ?? {}), ...(version < 100 ? { quiet: true } : {}) };
    return { ...p, settings, ...(version < 198 ? { demoAll: false } : {}), storeId, personId: person.id, role: person.role,
      ...(version < SEED_VERSION ? { db: structuredClone(SEED) } : {}) } as AppState;   // any bump of the version reseeds the demo data
  },
  onRehydrateStorage: () => (state) => { applyTrackerConfig(state?.db?.trackerConfig); },
  /* the RTW edition never touches the MTM customer orders (3.6 MB), so they are not saved there */
  partialize: s => ({ db: RTW_ONLY ? (({ customerOrders: _co, ...rest }) => rest)(s.db) as Db : s.db, role: s.role, personId: s.personId, storeId: s.storeId, factoryId: s.factoryId, settings: s.settings, demoAll: s.demoAll, views: s.views }),
}));

/* Screens read the role through this, never off the raw store. `role` is what
   you may act as — everything, while walkthrough mode is on. `myRole` is who
   you actually are, which is what every "whose step is this" line is written
   from. Turn walkthrough mode off and the two are the same again. */
export function useApp(): AppState & { myRole: RoleId } {
  const s = useAppStore();
  /* 18 Nov 2026: quiet mode is no longer a switch; guidance stays off */
  const acting = s.demoAll ? 'owner' : (s.portalRole ?? s.role);
  return { ...s, myRole: s.demoAll ? s.role : acting, role: acting, settings: s.settings.quiet ? s.settings : { ...s.settings, quiet: true } };
}

export type { RtwOption };

/* dev only: lets a scripted walkthrough (the handover video) switch the signed-in person without a reload */
if (import.meta.env.DEV) (window as unknown as { __plm?: typeof useAppStore }).__plm = useAppStore;
