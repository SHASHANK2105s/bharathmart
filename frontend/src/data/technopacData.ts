import type { MachineryProduct } from "./technopacCompany";
import { TECHNOPAC_PRODUCTS_PART_1 } from "./technopacProductsPart1";
import { TECHNOPAC_PRODUCTS_PART_2 } from "./technopacProductsPart2";
import { TECHNOPAC_PRODUCTS_PART_3 } from "./technopacProductsPart3";
import { TECHNOPAC_PRODUCTS_PART_4 } from "./technopacProductsPart4";
import { TECHNOPAC_PRODUCTS_PART_5 } from "./technopacProductsPart5";

export * from "./technopacCompany";

export const TECHNOPAC_PRODUCTS: MachineryProduct[] = [
  ...TECHNOPAC_PRODUCTS_PART_1,
  ...TECHNOPAC_PRODUCTS_PART_2,
  ...TECHNOPAC_PRODUCTS_PART_3,
  ...TECHNOPAC_PRODUCTS_PART_4,
  ...TECHNOPAC_PRODUCTS_PART_5,
];
