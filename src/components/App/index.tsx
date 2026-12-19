import type {FunctionComponent} from 'react'

import FuguHeader from 'fugu-header'
import {Link, Route, Switch} from 'wouter'

import Dashboard from '#component/Dashboard'
import Home from '#component/Home'
import Setup from '#component/Setup'
import {TooltipProvider} from '#component/Tooltip'

import css from './style.module.sass'

const NotFound: FunctionComponent = () => <div className={css.notFound}>
  <h1>Not found</h1>
  <p>This page does not exist.</p>
  <p><Link href='/setup'>Go to the setup</Link> or <Link href='/demo'>try the demo</Link>.</p>
</div>
// Pages without a header of their own still need something to drag the window by when they own its title bar.
const TitleBar: FunctionComponent = () => <FuguHeader className={css.titleBar} />
const App: FunctionComponent = () => <div className={css.container}>
  <TooltipProvider>

    <Switch>
      <Route path='/home'><TitleBar /><Home /></Route>
      <Route path='/setup'><TitleBar /><Setup /></Route>
      <Route path='/demo'><Dashboard demo /></Route>
      <Route path='/'><Dashboard /></Route>
      <Route><TitleBar /><NotFound /></Route>
    </Switch>

  </TooltipProvider>
</div>

export default App
