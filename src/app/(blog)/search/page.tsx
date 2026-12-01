import { codePageRoute } from "../code-page-route";

const route = codePageRoute("/search");
export const generateMetadata = route.generateMetadata;
export default route.Page;
