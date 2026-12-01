import { peopleComponents } from "./component-ids";
import PeoplePage from "./render";
import { PeopleMessageField } from "./message-field";

const components = {
  [peopleComponents.page]: PeoplePage,
  [peopleComponents.message]: PeopleMessageField,
};

export default components;
