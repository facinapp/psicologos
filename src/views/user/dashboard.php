<!-- Hero Section -->
<div class="hero-section">
    <div class="container">
        <div class="row">
            <div class="col-lg-12 text-center">
                <h1 class="display-4 fw-bold text-white mb-4">
                    <i class="bi bi-person-circle me-3"></i>My Dashboard
                </h1>
                <p class="lead text-white-50">Welcome back, <?= htmlspecialchars($user['full_name']) ?>!</p>
            </div>
        </div>
    </div>
</div>

<!-- Dashboard Content -->
<div class="container my-5">
    <div class="row g-4">
        <!-- Book Appointment -->
        <div class="col-md-6 col-lg-4">
            <div class="card dashboard-card h-100">
                <div class="card-body text-center">
                    <div class="dashboard-icon text-primary mb-3">
                        <i class="bi bi-calendar-plus" style="font-size: 3rem;"></i>
                    </div>
                    <h5 class="card-title">Book Appointment</h5>
                    <p class="card-text text-muted">Schedule a new appointment with available time slots</p>
                    <a href="/book" class="btn btn-primary">
                        <i class="bi bi-plus-circle me-2"></i>Book Now
                    </a>
                </div>
            </div>
        </div>

        <!-- My Appointments -->
        <div class="col-md-6 col-lg-4">
            <div class="card dashboard-card h-100">
                <div class="card-body text-center">
                    <div class="dashboard-icon text-success mb-3">
                        <i class="bi bi-calendar-check" style="font-size: 3rem;"></i>
                    </div>
                    <h5 class="card-title">My Appointments</h5>
                    <p class="card-text text-muted">View and manage your scheduled appointments</p>
                    <a href="/appointments" class="btn btn-success">
                        <i class="bi bi-list-ul me-2"></i>View All
                    </a>
                </div>
            </div>
        </div>

        <!-- My Profile -->
        <div class="col-md-6 col-lg-4">
            <div class="card dashboard-card h-100">
                <div class="card-body text-center">
                    <div class="dashboard-icon text-info mb-3">
                        <i class="bi bi-person-gear" style="font-size: 3rem;"></i>
                    </div>
                    <h5 class="card-title">My Profile</h5>
                    <p class="card-text text-muted">Update your personal information and settings</p>
                    <a href="/profile" class="btn btn-info">
                        <i class="bi bi-pencil me-2"></i>Edit Profile
                    </a>
                </div>
            </div>
        </div>
    </div>

    <!-- Quick Info -->
    <div class="row mt-5">
        <div class="col-12">
            <div class="card">
                <div class="card-header">
                    <h5 class="mb-0"><i class="bi bi-info-circle me-2"></i>Account Information</h5>
                </div>
                <div class="card-body">
                    <div class="row">
                        <div class="col-md-6">
                            <p><strong>Username:</strong> <?= htmlspecialchars($user['username']) ?></p>
                            <p><strong>Email:</strong> <?= htmlspecialchars($user['email']) ?></p>
                        </div>
                        <div class="col-md-6">
                            <p><strong>Full Name:</strong> <?= htmlspecialchars($user['full_name']) ?></p>
                            <p><strong>Member Since:</strong> 
                                <?= isset($user['created_at']) && $user['created_at'] ? date('F j, Y', strtotime($user['created_at'])) : 'Unknown' ?>
                            </p>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>

    <!-- Tips -->
    <div class="row mt-4">
        <div class="col-12">
            <div class="alert alert-info">
                <h6><i class="bi bi-lightbulb me-2"></i>Quick Tips:</h6>
                <ul class="mb-0">
                    <li>You can book appointments up to 30 days in advance</li>
                    <li>Please arrive 5 minutes early for your appointment</li>
                    <li>You can cancel appointments up to 24 hours before the scheduled time</li>
                </ul>
            </div>
        </div>
    </div>
</div>

<style>
.dashboard-card {
    transition: transform 0.2s ease-in-out;
    border: none;
    box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
}

.dashboard-card:hover {
    transform: translateY(-5px);
    box-shadow: 0 8px 15px rgba(0, 0, 0, 0.2);
}
</style>
