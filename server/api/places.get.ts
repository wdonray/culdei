import { searchPlaces } from "../utils/places";

export default defineEventHandler((event) => {
  const query = getQuery(event);
  const search = typeof query.q === "string" ? query.q : "";
  return { places: searchPlaces(search) };
});
