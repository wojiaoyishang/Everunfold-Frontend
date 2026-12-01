import { codePageRoute } from "../code-page-route";

const route = codePageRoute("/article");
export const generateMetadata = route.generateMetadata;
export default route.Page;
