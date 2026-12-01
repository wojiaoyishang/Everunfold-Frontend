import { codePageRoute } from "../code-page-route";

const route = codePageRoute("/ss");
export const generateMetadata = route.generateMetadata;
export default route.Page;
