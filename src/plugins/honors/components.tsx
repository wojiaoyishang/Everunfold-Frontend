import { honorsComponents } from "./component-ids";
import HonorsPage from "./render";
import { HonorField } from "./field";
import { HonorImageField } from "./image-field";

const components = {
  [honorsComponents.page]: HonorsPage,
  [honorsComponents.field]: HonorField,
  [honorsComponents.image]: HonorImageField,
};

export default components;
