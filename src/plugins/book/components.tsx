import { bookComponents } from "./component-ids";
import { BookPage } from "./render";
import { BookCategoryField, BookCoverField } from "./fields";

const components = {
  [bookComponents.page]: BookPage,
  [bookComponents.cover]: BookCoverField,
  [bookComponents.category]: BookCategoryField,
};

export default components;
