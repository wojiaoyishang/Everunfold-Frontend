import { codePageRoute } from "../code-page-route";

const route = codePageRoute("/archives");
export const generateMetadata = route.generateMetadata;
export default route.Page;
