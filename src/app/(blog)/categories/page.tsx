import { codePageRoute } from "../code-page-route";

const route = codePageRoute("/categories");
export const generateMetadata = route.generateMetadata;
export default route.Page;
