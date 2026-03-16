# Gate Pass Flow (Student ↔ Admin ↔ Gatekeeper)

## 1) Approval Workflow (Swimlane Style)

```mermaid
sequenceDiagram
    autonumber
    participant Student
    participant ClientApp as Student App
    participant Server as Gate API
    participant Admin as Admin App
    participant Gatekeeper as Gatekeeper App

    Student->>ClientApp: Fill gate pass form
    ClientApp->>Server: POST /api/gate/passes
    Server-->>ClientApp: 201 Created (status=PENDING)

    Admin->>Server: GET /api/gate/passes/pending
    Server-->>Admin: Pending list

    alt Approve
        Admin->>Server: POST /api/gate/passes/:id/approve
        Server-->>Admin: status=APPROVED
        Server-->>ClientApp: Notification PASS_APPROVED
    else Reject
        Admin->>Server: POST /api/gate/passes/:id/reject
        Server-->>Admin: status=REJECTED
        Server-->>ClientApp: Notification PASS_REJECTED
    end

    Student->>Server: GET /api/gate/passes/:id/qr-token?stage=EXIT
    Server-->>Student: Signed short-lived token

    Gatekeeper->>Server: POST /api/gate/scan/exit (token)
    Server-->>Gatekeeper: Exit marked; state=OUTSIDE_CAMPUS

    Student->>Server: GET /api/gate/passes/:id/qr-token?stage=CAMPUS_ENTRY
    Gatekeeper->>Server: POST /api/gate/scan/campus-entry (token)
    Server-->>Gatekeeper: Campus entry marked; state=INSIDE_CAMPUS

    Student->>Server: GET /api/gate/passes/:id/qr-token?stage=HOSTEL_ENTRY
    Gatekeeper->>Server: POST /api/gate/scan/hostel-entry (token + lat/long)
    Server-->>Gatekeeper: Hostel entry marked; state=INSIDE_HOSTEL
```

## 2) Status and Movement State Transitions

```mermaid
stateDiagram-v2
    [*] --> PENDING : Student submits pass
    PENDING --> APPROVED : Admin approve
    PENDING --> REJECTED : Admin reject

    APPROVED --> OUTSIDE_CAMPUS : Gatekeeper scans EXIT token
    OUTSIDE_CAMPUS --> INSIDE_CAMPUS : Gatekeeper scans CAMPUS_ENTRY token
    INSIDE_CAMPUS --> INSIDE_HOSTEL : Gatekeeper scans HOSTEL_ENTRY token

    APPROVED --> LATE : Return time exceeded before completion
    LATE --> INSIDE_CAMPUS : Campus entry (late)
    INSIDE_CAMPUS --> COMPLETED : Hostel entry within allowed return
    INSIDE_CAMPUS --> LATE : Hostel entry after expected return

    REJECTED --> [*]
    COMPLETED --> [*]
    LATE --> [*]
```

## 3) Important Rules

- Only one active pass per student is allowed for statuses `PENDING` or `APPROVED`.
- Student can cancel only a `PENDING` pass.
- QR token is issued only when pass is `APPROVED` or `LATE`.
- Scan tokens are stage-bound (`EXIT`, `CAMPUS_ENTRY`, `HOSTEL_ENTRY`) and consumed on use.
- `HOSTEL_ENTRY` requires geofence validation (latitude/longitude).
- If return is beyond expected return time, final status becomes `LATE`.

## 4) Main Endpoints Used in This Flow

- Student create/cancel/list: `POST /api/gate/passes`, `DELETE /api/gate/passes/:gatePassId`, `GET /api/gate/passes/my`
- Admin review: `GET /api/gate/passes/pending`, `POST /api/gate/passes/:gatePassId/approve`, `POST /api/gate/passes/:gatePassId/reject`
- Token & artifact: `GET /api/gate/passes/:gatePassId/qr-token`, `GET /api/gate/passes/:gatePassId/qr-image`, `GET /api/gate/passes/:gatePassId/pdf`
- Gatekeeper verification: `POST /api/gate/scan/exit`, `POST /api/gate/scan/campus-entry`, `POST /api/gate/scan/hostel-entry`