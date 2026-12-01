import { codePageRoute } from "./code-page-route";

const route = codePageRoute("/");
export const generateMetadata = route.generateMetadata;
export default route.Page;
