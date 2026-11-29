/**
 * The router surface the story mocks use.
 *
 * The stories render app components outside a real router, so this module
 * re-exports react-router's primitives under the names the mocks already
 * import. `MemoryRouter` takes a list of path patterns and renders the first
 * match, which is what the story fixtures expect.
 */
export {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router"

/** Story fixtures never suspend on navigation, so nothing is ever routing. */
export function useIsRouting() {
  return false
}
