export type { CompanyForReference } from "./contracts/company.types";
export type { PersonForReference } from "./contracts/person.types";
export { addCompany, addPerson } from "./services/add-contact";
export { companyScope } from "./services/company-scope";
export { personScope } from "./services/person-scope";
export {
  listGroups,
  requireCompany,
  requireGroup,
  requirePerson,
  requirePersonOfCompany,
} from "./services/references";
