import type {ParameterKey, QueryParameters} from '#src/queryParameters.ts'

import {useState} from 'react'
import {useLocation, useSearch} from 'wouter'

import {readQueryParameters} from '#src/queryParameters.ts'

/** URL input is read-only. Only /setup explicitly serializes a draft into a link. */
export const useParameters = () => {
  const search = useSearch()
  const [path] = useLocation()
  const {origin} = location
  return {
    ...readQueryParameters(`${origin}${path}?${search}`),
    search,
  }
}

/** A dashboard starts from the link and keeps all subsequent changes in component state. */
export const useDashboardParameters = () => {
  const parsed = useParameters()
  const [initial] = useState(() => parsed)
  const [values, setValues] = useState(() => initial.values)
  const setParameter = <Key extends ParameterKey>(key: Key, value: QueryParameters[Key]) => {
    setValues(current => ({
      ...current,
      [key]: value,
    }))
  }
  return {
    values,
    setParameter,
    errors: initial.errors,
    search: initial.search,
  }
}
