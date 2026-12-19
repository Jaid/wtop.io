import type {Profile, SimProcess, SimulatedHost} from './SimulatedHost.ts'

import {gigabyte, megabyte} from './units.ts'

type ContainerStartContext = {
  age: number
  container: ContainerKey
  host: SimulatedHost
  parent: number
  restart: () => void
}

type ContainerDefinition = {
  image: string
  name: string
  start: (context: ContainerStartContext) => void
}

const aged = (context: ContainerStartContext, process: SimProcess, spread = 0.05) => {
  if (context.age > 0) {
    context.host.age(process, context.age * (1 - context.host.random.range(0, spread)))
  }
  return process
}
export const containerDefinitions = {
  postgres: {
    name: 'postgres',
    image: 'postgres:19-alpine',
    start: context => {
      const {host, container, parent} = context
      const main = aged(context, host.spawn({
        comm: 'postgres',
        cmdline: ['postgres', '-c', 'shared_buffers=4GB', '-c', 'max_connections=200', '-c', 'effective_io_concurrency=200'],
        ppid: parent,
        container,
        uid: 70,
        profile: {
          cpu: 0.004,
          memory: 180 * megabyte,
        },
      }))
      const child = (title: string, profile: Partial<Profile>) => {
        const spawn = () => host.spawn({
          comm: 'postgres',
          cmdline: [`postgres: ${title}`],
          ppid: main.pid,
          container,
          uid: 70,
          profile,
          respawn: spawn,
        })
        return aged(context, spawn(), 0.02)
      }
      child('checkpointer', {
        cpu: 0.001,
        memory: 1.9 * gigabyte,
        write: 180_000,
        burst: {
          chance: 1 / 90,
          cpu: 0.2,
          duration: [3, 8],
          write: 60 * megabyte,
        },
      })
      child('background writer', {
        cpu: 0.001,
        memory: 700 * megabyte,
        write: 40_000,
      })
      child('walwriter', {
        cpu: 0.002,
        memory: 24 * megabyte,
        write: 300_000,
      })
      child('autovacuum launcher', {
        cpu: 0.0005,
        memory: 12 * megabyte,
        burst: {
          chance: 1 / 120,
          cpu: 0.6,
          duration: [4, 15],
          read: 40 * megabyte,
        },
      })
      child('logical replication launcher', {
        cpu: 0.0001,
        memory: 9 * megabyte,
      })
      for (let index = 0; index < 6; index++) {
        child(`app appdb 172.19.0.${host.random.int(3, 9)}(${host.random.int(40_000, 60_000)}) idle`, {
          cpu: 0.03,
          memory: 140 * megabyte,
          diurnal: true,
          burst: {
            chance: 1 / 25,
            cpu: 0.8,
            duration: [0.3, 3],
            read: 25 * megabyte,
          },
        })
      }
    },
  },
  redis: {
    name: 'redis',
    image: 'valkey/valkey:9.2-alpine',
    start: context => {
      const {host, container, parent} = context
      aged(context, host.spawn({
        comm: 'valkey-server',
        cmdline: ['valkey-server *:6379'],
        ppid: parent,
        container,
        uid: 999,
        threads: 6,
        profile: {
          cpu: 0.03,
          memory: 1.2 * gigabyte,
          memoryJitter: 3 * megabyte,
          diurnal: true,
          write: 20_000,
        },
      }))
    },
  },
  api: {
    name: 'api',
    image: 'ghcr.io/jaid/shop-api:demo',
    start: context => {
      const {host, container, parent} = context
      const init = aged(context, host.spawn({
        comm: 'tini',
        cmdline: ['/sbin/tini', '--', 'node', '--enable-source-maps', 'dist/server.js'],
        ppid: parent,
        container,
        uid: 1000,
        profile: {
          cpu: 0,
          memory: 1 * megabyte,
        },
      }))
      aged(context, host.spawn({
        comm: 'node',
        cmdline: ['node', '--enable-source-maps', '--max-old-space-size=2048', 'dist/server.js', '--port=3000', '--database-url=postgres://app:hunter2@postgres:5432/appdb', '--redis', 'redis://redis:6379/0'],
        ppid: init.pid,
        container,
        uid: 1000,
        threads: 11,
        profile: {
          cpu: 0.45,
          noise: 0.5,
          memory: 420 * megabyte,
          memoryJitter: 6 * megabyte,
          diurnal: true,
          burst: {
            chance: 1 / 18,
            cpu: 0.9,
            duration: [1, 5],
          },
        },
      }))
    },
  },
  worker: {
    name: 'worker',
    image: 'ghcr.io/jaid/shop-worker:demo',
    start: context => {
      const {host, container, parent} = context
      const main = aged(context, host.spawn({
        comm: 'celery',
        cmdline: ['/usr/local/bin/python3', '-m', 'celery', '-A', 'tasks', 'worker', '--concurrency=4', '--loglevel=INFO'],
        ppid: parent,
        container,
        uid: 1000,
        threads: 3,
        profile: {
          cpu: 0.01,
          memory: 190 * megabyte,
        },
      }))
      for (let index = 0; index < 4; index++) {
        const spawn = () => host.spawn({
          comm: 'celery',
          cmdline: ['/usr/local/bin/python3', '-m', 'celery', '-A', 'tasks', 'worker', '--concurrency=4', '--loglevel=INFO'],
          ppid: main.pid,
          container,
          uid: 1000,
          respawn: spawn,
          profile: {
            cpu: 0.008,
            memory: 230 * megabyte,
            memoryJitter: 4 * megabyte,
            burst: {
              chance: 1 / 40,
              cpu: 0.95,
              duration: [2, 10],
              read: 2 * megabyte,
              write: 1 * megabyte,
            },
          },
        })
        aged(context, spawn(), 0.01)
      }
    },
  },
  nginx: {
    name: 'nginx',
    image: 'nginx:1.31-alpine',
    start: context => {
      const {host, container, parent} = context
      const master = aged(context, host.spawn({
        comm: 'nginx',
        cmdline: ['nginx: master process nginx -g daemon off;'],
        ppid: parent,
        container,
        reloadsOnHup: true,
        profile: {
          cpu: 0.0005,
          memory: 11 * megabyte,
        },
      }))
      for (let index = 0; index < 4; index++) {
        const spawn = () => host.spawn({
          comm: 'nginx',
          cmdline: ['nginx: worker process'],
          ppid: master.pid,
          container,
          uid: 101,
          respawn: spawn,
          profile: {
            cpu: 0.06,
            memory: 14 * megabyte,
            diurnal: true,
            write: 30_000,
            burst: {
              chance: 1 / 40,
              cpu: 0.3,
              duration: [0.5, 2],
            },
          },
        })
        aged(context, spawn(), 0.01)
      }
    },
  },
  prometheus: {
    name: 'prometheus',
    image: 'prom/prometheus:v3.16.0',
    start: context => {
      const {host, container, parent} = context
      aged(context, host.spawn({
        comm: 'prometheus',
        cmdline: ['/bin/prometheus', '--config.file=/etc/prometheus/prometheus.yml', '--storage.tsdb.path=/prometheus', '--storage.tsdb.retention.time=90d'],
        ppid: parent,
        container,
        uid: 65_534,
        threads: 21,
        profile: {
          cpu: 0.16,
          memory: 890 * megabyte,
          memoryJitter: 5 * megabyte,
          write: 900_000,
          burst: {
            chance: 1 / 60,
            cpu: 1.4,
            duration: [2, 6],
            read: 80 * megabyte,
            write: 30 * megabyte,
          },
        },
      }))
    },
  },
  grafana: {
    name: 'grafana',
    image: 'grafana/grafana:13.3.1',
    start: context => {
      const {host, container, parent} = context
      aged(context, host.spawn({
        comm: 'grafana',
        cmdline: ['grafana', 'server', '--homepath=/usr/share/grafana', '--config=/etc/grafana/grafana.ini', '--packaging=docker', 'cfg:default.log.mode=console'],
        ppid: parent,
        container,
        uid: 472,
        threads: 23,
        profile: {
          cpu: 0.015,
          memory: 310 * megabyte,
          burst: {
            chance: 1 / 45,
            cpu: 0.7,
            duration: [1, 3],
          },
        },
      }))
    },
  },
  ollama: {
    name: 'ollama',
    image: 'ollama/ollama:0.40.17-rocm',
    start: context => {
      const {host, container, parent} = context
      const serve = aged(context, host.spawn({
        comm: 'ollama',
        cmdline: ['/bin/ollama', 'serve'],
        ppid: parent,
        container,
        uid: 998,
        threads: 30,
        profile: {
          cpu: 0.01,
          memory: 420 * megabyte,
        },
      }))
      aged(context, host.spawn({
        comm: 'ollama_llama_se',
        cmdline: ['/usr/bin/ollama', 'runner', '--model', '/root/.ollama/models/blobs/sha256-6e4c38e1172f42fdbff13edf9a7a017679fb82b0fde415a3e8b3c31c6ed4a4e4', '--ctx-size', '16384', '--batch-size', '512', '--n-gpu-layers', '99', '--threads', '12', '--parallel', '2', '--port', '41239'],
        ppid: serve.pid,
        container,
        uid: 998,
        threads: 38,
        profile: {
          cpu: 0.02,
          memory: 2.3 * gigabyte,
          burst: {
            chance: 1 / 25,
            cpu: 1.1,
            duration: [6, 28],
            gpu: 0.97,
          },
        },
      }), 0.5)
    },
  },
} satisfies Record<string, ContainerDefinition>

export type ContainerKey = keyof typeof containerDefinitions

export const containerKeys = Object.keys(containerDefinitions) as Array<ContainerKey>
