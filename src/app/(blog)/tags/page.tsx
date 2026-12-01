import { codePageRoute } from "../code-page-route";

const route = codePageRoute("/tags");
export const generateMetadata = route.generateMetadata;
export default route.Page;
