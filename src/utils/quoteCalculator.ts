import { Material, PrintSettings, QuoteResult, FileAnalysis } from '../types'
import { STANDARD_PRINT } from '../data/standardPrint'
import type { PlatePlan } from './modelGeometry'

// Bambu Lab A1 build volume (256 x 256 x 256 mm)
export const BUILD_VOLUME = {
  x: 256,
  y: 256,
  z: 256
}

// Base labor cost in Naira
const BASE_LABOR_COST = 500
const LABOR_PER_HOUR = 300

// ---------------------------------------------------------------------------
// From a sliced model. The numbers are fitted to about 270 slices of 102 models
// made by Bambu Studio for the A1 (0.4 mm nozzle, its standard profiles).
// ---------------------------------------------------------------------------

const INFILL_LINES = 0.96 // infill lines are rounded, so 20% infill fills a little under 20%
const INFILL_EDGE = 0.32
const START_LINE_MM3 = 53 // the line the printer draws beside every print

// Slicers push out a little less plastic than the lines need: 2% less for PLA, 5% for the others.
const flowRatio = (material: Material): number => (/pla/i.test(material.shortName) ? 0.98 : 0.95)

const WALL_FLOW = 10.3 // mm³/s for walls and solid skin, at a 0.2 mm layer
const INFILL_FLOW = 8.4
const SUPPORT_FLOW = 2.9
const FLOW_BY_LAYER_HEIGHT = 0.52
const START_SECONDS = 95
const SECONDS_PER_LAYER = 4.05
const SECONDS_BY_LAYER_SIZE = 0.089 // for the square root of its solid part in mm³
const SECONDS_PER_TURN = 0.012 // per radian
const SECONDS_PER_ISLAND = 1.1

const printsSupport = (plan: PlatePlan, analysis: FileAnalysis, settings: PrintSettings): boolean =>
  settings.supportEnabled || (plan.supports ?? Boolean(analysis.needsSupport))

const infillOf = (plan: PlatePlan, settings: PrintSettings): number => plan.infillPercentage ?? settings.infillPercentage

const infillShare = (percentage: number): number => (percentage >= 100 ? 1 : (percentage / 100) * INFILL_LINES)

/** Plastic for one unit, in cm³. */
const plasticOfPlans = (plans: PlatePlan[], analysis: FileAnalysis, material: Material, settings: PrintSettings) => {
  const toCm3 = flowRatio(material) / 1000
  let model = 0
  let support = 0
  for (const plan of plans) {
    const infill = infillOf(plan, settings)
    model += plan.solid + plan.sparse * infillShare(infill)
    if (infill > 0 && infill < 100) model += plan.infillEdge * INFILL_EDGE
    if (!plan.sharesPlate) model += START_LINE_MM3
    if (printsSupport(plan, analysis, settings)) support += plan.support
  }
  return { model: model * toCm3, support: support * toCm3, total: (model + support) * toCm3 }
}

/** Print time for one unit, in seconds. */
const secondsOfPlans = (plans: PlatePlan[], analysis: FileAnalysis, material: Material, settings: PrintSettings): number => {
  let seconds = 0
  for (const plan of plans) {
    const { layerHeight, layerSolid, layerSparse, support, turns, islands } = plan
    const speed = (material.printSpeed / 100) * (layerHeight / 0.2) ** FLOW_BY_LAYER_HEIGHT
    const infill = infillShare(infillOf(plan, settings)) / INFILL_FLOW
    let flowing = printsSupport(plan, analysis, settings) ? support / SUPPORT_FLOW : 0
    for (let layer = 0; layer < layerSolid.length; layer += 1) {
      flowing += layerSolid[layer] / WALL_FLOW + layerSparse[layer] * infill
      seconds += Math.sqrt(Math.max(0, layerSolid[layer])) * SECONDS_BY_LAYER_SIZE
    }
    seconds += flowing / speed + turns * SECONDS_PER_TURN + islands * SECONDS_PER_ISLAND
    if (!plan.sharesPlate) seconds += START_SECONDS + layerSolid.length * SECONDS_PER_LAYER
  }
  return seconds
}

// ---------------------------------------------------------------------------
// From the volume and the surface alone, for a model that could not be sliced.
// ---------------------------------------------------------------------------

// Printed shell thickness = perimeter walls + an allowance for the solid top
// and bottom skins. At a 0.4 mm nozzle each wall lays down ~0.42 mm, so the
// standard 2-wall profile gives 0.9 mm. Calibrated against Bambu Studio: a
// 2-wall slice came in at 285.54 g against 283.1 g estimated.
const WALL_LINE_WIDTH_MM = 0.42
const SKIN_ALLOWANCE_MM = 0.06

const getShellThickness = (settings: PrintSettings): number =>
  (settings.wallCount || STANDARD_PRINT.wallCount) * WALL_LINE_WIDTH_MM + SKIN_ALLOWANCE_MM

// Average volumetric throughput in mm³/s, i.e. how fast material actually goes
// down once travel, retraction and perimeter slowdowns are averaged in: the
// middle of the 102 test models at a 0.2 mm layer.
const BASE_FLOW_MM3_PER_SEC = 4.6

// Support structures print sparse, so they use far less material than the
// volume they occupy.
const FORCED_SUPPORT_FRACTION = 0.08

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value))

// Surface area in cm². Falls back to the bounding box (exact for the manual
// "enter dimensions" mode, which describes a solid box).
const getSurfaceArea = (analysis: FileAnalysis): number => {
  if (analysis.surfaceArea && analysis.surfaceArea > 0) {
    return analysis.surfaceArea
  }
  const { x, y, z } = analysis.dimensions
  if (x > 0 && y > 0 && z > 0) {
    return (2 * (x * y + y * z + z * x)) / 100 // mm² -> cm²
  }
  return 0
}

// Support material for one unit, in cm³.
export const getSupportVolume = (
  analysis: FileAnalysis,
  modelVolumeCm3: number,
  settings: PrintSettings
): number => {
  const detected = analysis.supportVolume || 0

  // Auto: only charge for support when the geometry actually needs it.
  if (!settings.supportEnabled) {
    return analysis.needsSupport ? detected : 0
  }

  // Forced on: always include something, even if no overhang was detected.
  return Math.max(detected, modelVolumeCm3 * FORCED_SUPPORT_FRACTION)
}

// Material actually extruded for one unit, in cm³ (model + support).
// A slicer prints the walls and top/bottom skins solid and fills only the
// interior at the infill percentage — so the split depends on the model's
// surface area, not a fixed ratio. Thin-walled or hollow models are almost
// entirely shell and come out much heavier than a flat 30/70 guess.
export const calculateMaterialVolume = (
  analysis: FileAnalysis,
  settings: PrintSettings
): { model: number; support: number; total: number } => {
  const volumeCm3 = Math.max(0, analysis.volume)
  const surfaceArea = getSurfaceArea(analysis)

  const shellVolume = surfaceArea > 0
    ? Math.min(volumeCm3, surfaceArea * getShellThickness(settings) * 0.1) // cm² × mm -> cm³
    : volumeCm3 * 0.3
  const interiorVolume = Math.max(0, volumeCm3 - shellVolume)

  const model = shellVolume + interiorVolume * (settings.infillPercentage / 100)
  const support = getSupportVolume(analysis, model, settings)

  return { model, support, total: model + support }
}

// Calculate estimated print time from the material actually extruded
export const calculatePrintTime = (
  materialVolumeCm3: number,
  material: Material,
  settings: PrintSettings
): number => {
  const speedFactor = material.printSpeed / 100
  const flow = clamp(BASE_FLOW_MM3_PER_SEC * speedFactor, 2, 16)

  const minutes = (materialVolumeCm3 * 1000) / flow / 60

  return Math.ceil(minutes * settings.quantity)
}

// Generate full quote. `plans` is what the slicer found; without it the weight is a rougher estimate.
export const calculateQuote = (
  analysis: FileAnalysis,
  material: Material,
  settings: PrintSettings,
  plans: PlatePlan[] | null
): QuoteResult => {
  const density = material.density || 1.24
  const given = (analysis.givenWeight ?? 0) / density
  const { model, support, total } = given
    ? { model: given, support: 0, total: given }
    : plans
      ? plasticOfPlans(plans, analysis, material, settings)
      : calculateMaterialVolume(analysis, settings)

  const weight = total * density * settings.quantity
  const supportWeight = support * density * settings.quantity
  const printTime = plans
    ? Math.ceil((secondsOfPlans(plans, analysis, material, settings) * settings.quantity) / 60)
    : calculatePrintTime(total, material, settings)

  const materialCost = weight * material.pricePerGram
  const laborCost = BASE_LABOR_COST + (printTime / 60) * LABOR_PER_HOUR

  const totalCost = materialCost + laborCost

  return {
    materialCost: Math.ceil(materialCost),
    printTime,
    laborCost: Math.ceil(laborCost),
    totalCost: Math.ceil(totalCost),
    weight: Math.round(weight * 10) / 10,
    supportWeight: Math.round(supportWeight * 10) / 10,
    hasSupport: support > 0,
    modelVolume: Math.round(model * 100) / 100
  }
}

// Format time for display
export const formatPrintTime = (minutes: number): string => {
  if (minutes < 60) {
    return `${minutes} min`
  }
  const hours = Math.floor(minutes / 60)
  const mins = minutes % 60
  if (hours < 24) {
    return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`
  }
  const days = Math.floor(hours / 24)
  const remainingHours = hours % 24
  return `${days}d ${remainingHours}h`
}

// Format currency (Nigerian Naira)
export const formatPrice = (amount: number): string => {
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  }).format(amount)
}

// Validate if model fits in build volume
export const validateDimensions = (dimensions: { x: number; y: number; z: number }): boolean => {
  return (
    dimensions.x <= BUILD_VOLUME.x &&
    dimensions.y <= BUILD_VOLUME.y &&
    dimensions.z <= BUILD_VOLUME.z
  )
}

// Get recommended settings based on use case
export const getRecommendedSettings = (useCase: string): PrintSettings => {
  const presets: Record<string, PrintSettings> = {
    draft: {
      layerHeight: 0.28,
      infillPercentage: 15,
      supportEnabled: false,
      quantity: 1,
      color: 'Black'
    },
    standard: {
      layerHeight: 0.2,
      infillPercentage: 20,
      supportEnabled: false,
      quantity: 1,
      color: 'Black'
    },
    quality: {
      layerHeight: 0.12,
      infillPercentage: 25,
      supportEnabled: false,
      quantity: 1,
      color: 'Black'
    },
    functional: {
      layerHeight: 0.2,
      infillPercentage: 40,
      supportEnabled: false,
      quantity: 1,
      color: 'Black',
      wallCount: 3
    },
    strong: {
      layerHeight: 0.16,
      infillPercentage: 60,
      supportEnabled: false,
      quantity: 1,
      color: 'Black',
      wallCount: 3
    }
  }
  
  return presets[useCase] || presets.standard
}
