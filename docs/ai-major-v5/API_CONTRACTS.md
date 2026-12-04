# v5 API contracts

POST /api/ai/v5/core/understand
Input: { text, userContext?, locale? }
Output: { intent, entities, constraints, confidence, modelVersion }

POST /api/ai/v5/core/decide
Input: { intent, candidates, userContext?, objective? }
Output: { ranked, explanation, confidence, policyFlags }

POST /api/ai/v5/procurement/create
Input: { requirementText, buyerContext?, maxSuppliers? }
Output: { workflowId, requirement, nextAction, shortlist }

POST /api/ai/v5/procurement/shortlist
Input: { workflowId, suppliers }
Output: { shortlist, approvalRequired }

POST /api/ai/v5/procurement/rfq-draft
Input: { workflowId, requirement, suppliers }
Output: { draft, recipients, approvalRequired }

POST /api/ai/v5/procurement/compare-quotes
Input: { workflowId, quotes, deliveryLocation? }
Output: { ranked, landedCost, recommendation, approvalRequired }

POST /api/ai/v5/trust/seller
Input: seller signals
Output: { score, band, reasons, flags, modelVersion }

POST /api/ai/v5/trust/buyer
Input: buyer signals
Output: { score, band, reasons, flags, modelVersion }

POST /api/ai/v5/catalog/analyze
Input: product/catalog/document payload
Output: { normalized, quality, duplicateCandidates, draftAttributes }

POST /api/ai/v5/price/analyze
Input: { product, marketSamples, shipping, tax }
Output: { marketPosition, landedCost, range, explanation }

POST /api/ai/v5/compatibility/check
Input: { primaryProduct, candidateProducts, rules? }
Output: { compatible, conditional, incompatible, explanations }

POST /api/ai/v5/events
Input: { eventType, entityType, entityId, metadata }
Output: { accepted, eventId }
