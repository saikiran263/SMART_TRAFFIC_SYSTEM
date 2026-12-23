<div align="center">

# 🌐 NAGARSETU

### Unified Urban Intelligence & Command Centre

**One City. One Network. Intelligent Decisions.**

*Predict. Prioritize. Optimize. Coordinate.*

![Hackathon](https://img.shields.io/badge/IGNITE-2026-orange)
![React](https://img.shields.io/badge/React-Frontend-61DAFB)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6)
![Google Maps](https://img.shields.io/badge/Google%20Maps-Platform-34A853)
![Status](https://img.shields.io/badge/Status-Prototype-success)

**IGNITE 2026 | 25-Hours Hackathon**

📍 Visakhapatnam, Andhra Pradesh, India

[Explore the Prototype](https://ai.studio/apps/22803562-b3da-4b56-8c5a-d91b3616de5b)

</div>

---

## 📖 Overview

Modern cities operate through multiple interconnected systems. Public transport, emergency response and traffic management depend on the same road infrastructure, yet their operational decisions are often made independently.

An accident can delay an ambulance, disrupt traffic flow, affect bus schedules and increase passenger waiting times simultaneously.

**NagarSetu** is a unified, map-first urban decision-support platform designed to address these interconnected challenges through a shared city digital twin and three specialized intelligence engines.

Rather than simply visualizing urban problems, NagarSetu is designed to analyze conditions, recommend feasible actions and coordinate decisions across multiple urban systems.

> Existing systems optimize individual urban problems. NagarSetu optimizes the relationships between them.

---

## 🎯 Problem Statements

NagarSetu addresses three interconnected problem statements from IGNITE 2026.

| Problem Statement | Domain | Objective |
|---|---|---|
| PS 4 | Public Transport | Passenger demand forecasting and dynamic fleet allocation |
| PS 5 | Emergency Response | Multi-incident prioritization and constrained resource allocation |
| PS 10 | Traffic Management | Adaptive traffic signal optimization |

### The underlying challenge

- Unpredictable passenger demand and overcrowding.
- Inefficient allocation of limited public transport fleets.
- Multiple simultaneous emergencies with limited resources.
- Traffic congestion affecting emergency response.
- Fixed signal timings that cannot respond effectively to changing demand.
- Fragmented decision-making across urban systems.

NagarSetu brings these challenges into a single coordinated operational framework.

---

## 💡 Our Solution

NagarSetu integrates three specialized intelligence engines through a centralized orchestrator.

| Intelligence Engine | Responsibility |
|---|---|
| 🚍 Transit Intelligence | Forecast demand, identify overcrowding and optimize fleet allocation |
| 🚑 Emergency Intelligence | Prioritize incidents, recommend resources and evaluate response routes |
| 🚦 Traffic Intelligence | Analyze queues, optimize signal timing and support emergency priority |
| 🧠 Central Orchestrator | Coordinate decisions and maintain a consistent shared city state |

### Operational workflow

```mermaid
flowchart LR
    A[Detect] --> B[Locate]
    B --> C[Analyze]
    C --> D[Recommend]
    D --> E[Coordinate]
    E --> F[Resolve]
    F --> A
```

The system follows a human-in-the-loop approach, keeping critical operational decisions under operator supervision.

---

## 🏙️ City Command Centre

NagarSetu uses Visakhapatnam as its geographic demonstration environment.

The command centre is designed around an interactive city map rather than a conventional collection of static dashboards.

### Monitored locations

- NAD Junction
- Maddilapalem
- Gajuwaka
- RTC Complex
- Asilmetta
- Hanumanthawaka
- Gopalapatnam
- Jagadamba
- Siripuram
- MVP Colony

### Core interface capabilities

- Interactive geographic exploration.
- Junction-level operational monitoring.
- Critical incident alerts.
- Contextual intelligence panels.
- Animated simulated vehicle tracking.
- Road-following route visualization.
- Dynamic arrival estimates.
- Emergency resource monitoring.
- Operator decision approvals.
- Interactive scenario testing.

Google Maps integration provides geographic visualization and road-routing capabilities when valid API access is available.

---

## 🏗️ System Architecture

NagarSetu follows a modular architecture built around a shared urban digital twin.

```mermaid
flowchart TD
    A[Data Sources] --> B[Shared City Digital Twin]

    A1[Passenger Demand] --> A
    A2[Traffic Conditions] --> A
    A3[Emergency Incidents] --> A
    A4[Resource Availability] --> A
    A5[Google Maps Platform] --> A

    B --> C[Transit Intelligence]
    B --> D[Emergency Intelligence]
    B --> E[Traffic Intelligence]

    C --> F[Central Orchestrator]
    D --> F
    E --> F

    F --> G[Decision Recommendations]
    G --> H[Human Operator]
    H --> I[City Command Centre]
    H -->|Approved Actions| B

    I --> J[Impact Analytics]
```

### Shared City Digital Twin

The digital twin represents the operational state of the city, including:

- Directed road network.
- Junctions and road connectivity.
- Public transport routes and bus stops.
- Passenger demand and vehicle occupancy.
- Emergency incidents and available resources.
- Traffic queues and signal states.
- Vehicle positions and route progress.

This shared representation allows the intelligence engines to evaluate related conditions rather than operating as isolated modules.

---

## 🚍 01 — Transit Intelligence

### Predict demand. Optimize capacity.

The transit intelligence engine addresses passenger overcrowding and inefficient fleet utilization.

### Decision workflow

```mermaid
flowchart LR
    A[Historical Demand] --> B[Demand Forecast]
    B --> C[Capacity Analysis]
    C --> D[Shortage Detection]
    D --> E[Fleet Optimization]
    E --> F[Allocation Recommendation]
```

### Core functionality

- Route-level passenger demand forecasting.
- Overcrowding and capacity shortage detection.
- Dynamic fleet redistribution.
- Passenger waiting-time analysis.
- Vehicle capacity and availability constraints.
- Route reassessment during road disruptions.

### Optimization objective

Reduce unmet passenger demand and unnecessary waiting while maintaining feasible fleet utilization.

### Operational constraints

- Limited fleet availability.
- Maximum vehicle capacity.
- Minimum route service.
- Vehicle repositioning requirements.
- Road accessibility.

### Illustrative allocation example

Assume six buses, each capable of serving 50 passengers within the selected service window.

| Route | Demand | Initial Buses | Optimized Buses |
|---|---:|---:|---:|
| Route A | 200 | 2 | 4 |
| Route B | 100 | 4 | 2 |
| Total | 300 | 6 | 6 |

The example demonstrates how redistribution can address capacity shortages without increasing the total fleet.

*This is an illustrative scenario, not a measured prototype result.*

---

## 🚑 02 — Emergency Intelligence

### Prioritize incidents. Allocate limited resources.

During simultaneous emergencies, allocating resources solely according to reporting order may not produce the most appropriate operational outcome.

NagarSetu uses explainable incident prioritization and constrained resource allocation.

### Urgency scoring model

```text
Urgency Score = 100 × (
    0.40 × Severity
  + 0.30 × Escalation Risk
  + 0.20 × People Affected
  + 0.10 × Waiting Factor
)
```

All input factors are normalized.

| Factor | Weight |
|---|---:|
| Incident Severity | 40% |
| Escalation Risk | 30% |
| People Affected | 20% |
| Waiting Factor | 10% |

The weights represent configurable prototype assumptions rather than clinically validated triage standards.

### Resource allocation considerations

- Incident urgency.
- Resource availability.
- Resource compatibility.
- Response capacity.
- Estimated travel time.
- Road accessibility.
- Existing resource commitments.

### Emergency response workflow

```mermaid
flowchart TD
    A[Incident Reported] --> B[Calculate Urgency]
    B --> C[Evaluate Available Resources]
    C --> D[Compare Feasible Routes]
    D --> E[Generate Recommendation]
    E --> F{Operator Approval}
    F -->|Approved| G[Simulated Dispatch]
    F -->|Rejected| H[Recompute Recommendation]
    H --> C
    G --> I[Track Response]
    I --> J[Resolve Incident]
```

The system is designed to explicitly identify unserved incidents rather than allocate unavailable resources.

---

## 🚦 03 — Traffic Intelligence

### Signals adapt to traffic, instead of traffic adapting to signals.

Traditional fixed-time signals may allocate green time inefficiently when traffic demand changes.

NagarSetu evaluates traffic conditions using a pressure-based adaptive signal model.

### Traffic pressure model

```text
Pressure =
    0.40 × Normalized Queue Length
  + 0.30 × Normalized Vehicle Density
  + 0.30 × Normalized Waiting Time
```

### Queue evolution model

```text
Next Queue = max(0, Current Queue + Arrivals - Departures)
```

The simulation evaluates changing vehicle arrivals and departures to represent evolving intersection conditions.

### Core capabilities

- Intersection queue monitoring.
- Traffic density analysis.
- Adaptive green-time recommendations.
- Connected intersection simulation.
- Lane blockage scenarios.
- Emergency signal priority simulation.

### Safety constraints

- Minimum and maximum green durations.
- Yellow clearance intervals.
- All-red clearance intervals.
- Pedestrian crossing requirements.
- Conflicting movement restrictions.
- Prevention of excessive waiting.

Emergency priority must remain subject to signal safety constraints.

---

## 🧠 Central Orchestrator — The Core Innovation

The central orchestrator is the coordination layer connecting all three intelligence engines.

An event occurring in one urban system can influence decisions in the other systems.

### Example: Accident during peak-hour traffic

```mermaid
flowchart TD
    A[Accident Reported] --> B[Emergency Prioritization]
    A --> C[Road Disruption Analysis]

    B --> D[Resource Allocation]
    D --> E[Operator Approval]
    E --> F[Simulated Ambulance Dispatch]

    C --> G[Traffic Reassessment]
    C --> H[Transit Route Reassessment]

    F --> I[Emergency Signal Priority]
    G --> I

    H --> J[Updated Fleet and Route Decisions]
    I --> K[Updated City State]
    J --> K

    K --> L[Command Centre and Analytics]
```

### Coordination principles

1. Respect hard safety constraints.
2. Support approved critical emergency response.
3. Prevent excessive waiting and resource conflicts.
4. Maintain public transport service requirements.
5. Improve overall traffic efficiency.

The orchestrator is what differentiates NagarSetu from three independent optimization applications.

---

## 📍 Road Routing & Vehicle Tracking

NagarSetu's tracking architecture is designed to combine geographic road geometry with locally simulated vehicle movement.

```mermaid
flowchart TD
    A[Google Routes API] --> B[Road Route Geometry]
    B --> C[Vehicle Simulation Engine]
    C --> D[Position Interpolation]
    D --> E[Directional Vehicle Marker]
    C --> F[ETA and Journey Progress]
    E --> G[Interactive City Map]
    F --> G
```

### Tracking experience

- Road-following route visualization.
- Smooth vehicle position interpolation.
- Direction-aware vehicle markers.
- Journey progress and remaining distance.
- Estimated arrival times.
- Vehicle-focused map exploration.
- Route reassessment during disruptions.

Vehicle animation is intended to execute locally rather than requesting external routing services on every animation frame.

This approach improves responsiveness and reduces unnecessary API usage.

---

## ⚙️ Technology Stack

| Technology | Purpose |
|---|---|
| React | Interactive component-based frontend |
| TypeScript | Structured application logic and typed data models |
| Google Maps Platform | Geographic visualization |
| Google Routes API | Road-following routing and travel-time estimates |
| Graph Algorithms | Road connectivity and feasible path computation |
| Simulation Engine | Dynamic urban operational modeling |
| Optimization Algorithms | Fleet allocation, resource matching and signal scheduling |
| Google AI Studio | AI-assisted application development and prototyping |

---

## 🧪 Scenario-Based Testing

NagarSetu is designed to evaluate urban decisions through configurable simulation scenarios.

| Scenario | Expected System Response |
|---|---|
| Morning rush hour | Detect demand surges and evaluate fleet allocation |
| Public transport overcrowding | Identify capacity shortages |
| Multiple simultaneous incidents | Prioritize incidents and recommend available resources |
| Ambulance unavailable | Recalculate feasible resource assignments |
| Road blockage | Reassess affected routes and traffic conditions |
| Heavy traffic congestion | Evaluate adaptive signal timing |
| Emergency during congestion | Coordinate emergency routing and simulated signal priority |

Scenario-based testing enables evaluation without requiring access to actual municipal infrastructure.

---

## 📊 Performance Evaluation

The evaluation framework compares three operational strategies:

1. Fixed baseline operations.
2. Independently optimized systems.
3. Integrated NagarSetu operations.

### Evaluation metrics

| Domain | Performance Indicators |
|---|---|
| Public Transport | Passenger waiting time, overcrowding, fleet utilization, passengers served |
| Emergency Response | Response time, resource utilization, unserved incidents |
| Traffic Management | Average vehicle waiting time, throughput, maximum queue length |
| Demand Forecasting | Mean Absolute Error (MAE), Root Mean Square Error (RMSE) |

Performance improvements should be calculated using equivalent initial conditions and comparable simulation scenarios.

No unverified improvement percentages are claimed.

---

## 🔍 Data Transparency

NagarSetu distinguishes real geographic information from simulated operational information.

| Data | Source |
|---|---|
| City geography | Google Maps Platform, when available |
| Road route geometry | External routing service, when available |
| Traffic-aware travel estimates | External routing service, when available |
| Passenger demand | Simulated or configured data |
| Bus and ambulance positions | Simulated vehicle tracking |
| Emergency incidents | Simulated or operator-generated |
| Intersection queue lengths | Traffic simulation |
| Signal phases | Adaptive signal simulation |

**NagarSetu is a software decision-support prototype. It is not connected to actual municipal traffic signals, emergency dispatch infrastructure or authorized live public transport GPS feeds.**

---

## 🚀 Explore the Prototype

### Live Application

[Launch NagarSetu](https://ai.studio/apps/22803562-b3da-4b56-8c5a-d91b3616de5b)

For the intended demonstration experience, select **Visakhapatnam** as the city.

Explore the city map, inspect monitored junctions and interact with the available intelligence modules.

Google Maps functionality depends on API availability, valid credentials and usage quotas.

When geographic services are unavailable, the application may operate using its schematic simulation fallback.

---

## 🔐 Security & Responsible Deployment

- Critical emergency decisions require human oversight.
- Prototype urgency scoring is not a substitute for clinical triage.
- Signal optimization requires safety validation before real-world deployment.
- Private API credentials must not be committed to the repository.
- External data access must comply with applicable authorization and platform requirements.
- Simulated operational data must not be represented as verified live municipal data.

---

## 🌍 Real-World Potential

NagarSetu provides a foundation for coordinated urban decision-support systems.

Potential applications include:

- Municipal command and control centres.
- Public transport fleet management.
- Emergency resource coordination.
- Intelligent transportation systems.
- Smart city mobility planning.
- Urban infrastructure simulation.
- Traffic management research.

A phased deployment could begin with selected junctions and existing data sources before expanding toward broader infrastructure integration.

---

## 🔮 Future Scope

- Authorized real-time GPS integration.
- Public transport scheduling and passenger demand feeds.
- Traffic camera and computer vision integration.
- IoT-based road density monitoring.
- Authorized emergency dispatch integration.
- Municipal traffic signal infrastructure integration.
- Advanced predictive models.
- Large-scale multi-junction optimization.
- Historical operational analytics.
- Field validation and model calibration.

---

## ⚠️ Current Limitations

- Operational conditions are primarily simulated.
- Real-world accuracy requires validation using authorized city data.
- External map and routing services depend on API availability and quotas.
- Optimization weights require domain-expert calibration.
- Citywide deployment requires infrastructure integration and safety assessment.

---

## 🏆 Hackathon

| Category | Details |
|---|---|
| Event | IGNITE 2026 |
| Duration | 25 Hours |
| Project | NagarSetu |
| Domain | Smart Cities and Urban Mobility |
| Problem Statements | PS 10 |
| Demonstration City | Visakhapatnam |

---

## 🤝 Acknowledgements

Developed as part of IGNITE 2026 to explore how coordinated computational intelligence can address interconnected urban mobility challenges.

Special acknowledgement to the open-source development ecosystem and geographic technology platforms supporting rapid software prototyping.

---

<div align="center">

## Building Smarter, Safer and More Connected Cities

NagarSetu is not simply a dashboard that monitors a city.

**It is an intelligence layer designed to help the city operate as one interconnected system.**

### Predict • Prioritize • Optimize • Coordinate

**NAGARSETU**

*One City. One Network. Intelligent Decisions.*

⭐ If you find this project meaningful, consider starring the repository.

</div>
